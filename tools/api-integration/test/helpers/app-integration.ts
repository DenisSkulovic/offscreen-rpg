import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';
import { startRuntime } from '@offscreen/worker/runtime';
import {
  startStorytellerDistributedLiveWorkers,
  type StorytellerDistributedLiveWorkers,
} from './storyteller-distributed-live-workers.js';
import { createLabApp } from '@offscreen/api-lab/create-lab-app';
import type { ChamberStorytellerControl } from '@offscreen/lab-support';
import type { StorytellerRuntimeOptions } from '@offscreen/story-engine/storyteller';
import { authOptions } from '@offscreen/api/auth';
import { requireCookie } from './require.js';

const databaseURL = process.env['DATABASE_TEST_URL'];
if (!databaseURL || new URL(databaseURL).pathname !== '/offscreen_auth_test') {
  throw new Error(
    'DATABASE_TEST_URL must target the disposable offscreen_auth_test database.',
  );
}

type SessionLogin = {
  headers: Headers;
  token: string;
};

export type AppIntegration = {
  database: Database;
  origin: string;
  /** Direct loopback API origin (fixed 3001); the browser origin stays `origin`. */
  apiOrigin?: string;
  /**
   * NEXT-E1 only (`webE1: true`): process stdout/stderr text captured in memory
   * while the host is up, never persisted. Callers must scan, not print, it.
   */
  capturedOutput?: () => string;
  auth: {
    $context: Promise<{
      internalAdapter: {
        updateSession: (
          token: string,
          data: { expiresAt: Date; updatedAt?: Date },
        ) => Promise<unknown>;
      };
    }>;
  };
  helpers: {
    login: (args: { userId: string }) => Promise<SessionLogin>;
  };
  user: { id: string; name: string; email: string };
  otherUser: { id: string };
  ownerId: string;
  cookie: string;
  otherCookie: string;
  restartWorker: () => Promise<void>;
  stopWorker: () => Promise<void>;
  workerTaskQueue: string;
  workerErrors: ReadonlyArray<{ name: string; message: string }>;
};

/** Nest listen port; must match the fixed local-compat loopback origin (127.0.0.1:3001). */
const INTEGRATION_API_PORT = 3001;
/** Next --port; web must be a local-compat build whose rewrites target INTEGRATION_API_PORT. */
const INTEGRATION_WEB_PORT = 3100;

async function release(steps: ReadonlyArray<() => void | Promise<void>>) {
  const failures: unknown[] = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 0) {
    return;
  }
  if (failures.length === 1) {
    throw failures[0];
  }
  throw new AggregateError(failures, 'App integration cleanup failed');
}

/** Shared API/web/worker/session stack for selectable auth and story suites. */
export async function withAppIntegration(
  run: (context: AppIntegration) => Promise<void>,
  options: {
    chamberStorytellerControl?: ChamberStorytellerControl;
    storytellerRuntime?: StorytellerRuntimeOptions;
    /** STORY03 T06: relay plus control and executor Temporal workers. */
    storytellerDistributedLive?: boolean;
    /** NEXT-E1 Q1: capture in-memory API output; no other behaviour change. */
    webE1?: true;
  } = {},
) {
  const config = readDatabaseConfig({ DATABASE_URL: databaseURL });
  await applyMigrations(
    config,
    fileURLToPath(
      new URL('../../../../../packages/foundation/db/migrations', import.meta.url),
    ),
  );
  const database = createDatabase(config, () => {});
  const apiPort = INTEGRATION_API_PORT;
  const webPort = INTEGRATION_WEB_PORT;
  const origin = `http://127.0.0.1:${webPort}`;
  const utilities = testUtils();
  const strictUtilities = {
    ...utilities,
    init(context: Parameters<typeof utilities.init>[0]) {
      const result = utilities.init(context);
      return { ...result, options: result.options ?? {} };
    },
  };
  const webOwnerHmacSecret = 'integration-only-not-a-runtime-secret-1234';
  const auth = betterAuth({
    ...authOptions(database, {
      origin,
      secret: webOwnerHmacSecret,
      githubClientId: 'test-client',
      githubClientSecret: 'test-secret',
    }),
    plugins: [strictUtilities],
  });
  const app = await createLabApp(database, auth, origin, {
    databaseConfig: config,
    webOwnerHmacSecret,
    ...(options.chamberStorytellerControl
      ? { chamberStorytellerControl: options.chamberStorytellerControl }
      : {}),
    ...(options.storytellerRuntime?.documentStore
      ? { documentStore: options.storytellerRuntime.documentStore }
      : {}),
  });
  const helpers = (await auth.$context).test;
  const user = await helpers.saveUser(
    helpers.createUser({ name: 'Integration Reader' }),
  );
  const otherUser = await helpers.saveUser(helpers.createUser());
  const captured: string[] = [];
  let restoreCapture: (() => void) | undefined;
  if (options.webE1) {
    const stdoutWrite = process.stdout.write;
    const stderrWrite = process.stderr.write;
    const tap = (original: typeof process.stdout.write) =>
      function (this: unknown, chunk: unknown, ...rest: unknown[]) {
        captured.push(
          typeof chunk === 'string'
            ? chunk
            : Buffer.isBuffer(chunk) || chunk instanceof Uint8Array
              ? Buffer.from(chunk).toString('utf8')
              : '',
        );
        return (original as (...args: unknown[]) => boolean).call(
          this,
          chunk,
          ...rest,
        );
      } as typeof process.stdout.write;
    process.stdout.write = tap(stdoutWrite);
    process.stderr.write = tap(stderrWrite);
    restoreCapture = () => {
      process.stdout.write = stdoutWrite;
      process.stderr.write = stderrWrite;
    };
  }
  let web: ReturnType<typeof spawn> | undefined;
  let exited: Promise<unknown> | undefined;
  let runtime: Awaited<ReturnType<typeof startRuntime>> | undefined;
  let distributedLive: StorytellerDistributedLiveWorkers | undefined;
  const workerTaskQueue = `browser-integration-${randomUUID()}`;
  const workerErrors: Array<{ name: string; message: string }> = [];
  const reportWorkerError = (error: unknown) => {
    workerErrors.push({
      name: error instanceof Error ? error.name : 'WorkerError',
      message: error instanceof Error ? error.message : 'worker_error',
    });
  };
  const stopWorker = async () => {
    await distributedLive?.stop();
    distributedLive = undefined;
    await runtime?.stop();
    runtime = undefined;
  };
  const restartWorker = async () => {
    await stopWorker();
    if (options.storytellerDistributedLive) {
      distributedLive = await startStorytellerDistributedLiveWorkers(database, {
        ...(options.storytellerRuntime
          ? { storytellerRuntime: options.storytellerRuntime }
          : {}),
      });
      return;
    }
    runtime = await startRuntime(
      database,
      {
        address: process.env['TEMPORAL_ADDRESS'] ?? '127.0.0.1:7233',
        namespace: 'default',
        taskQueue: workerTaskQueue,
      },
      reportWorkerError,
      options.storytellerRuntime,
    );
  };
  try {
    // The local-compat web artifact binds /api to fixed 127.0.0.1:3001; the runtime profile must
    // equal the artifact marker. Do not use an ephemeral apiPort.
    await app.listen(apiPort, '127.0.0.1');
    web = spawn(
      process.execPath,
      [
        'node_modules/next/dist/bin/next',
        'start',
        '--hostname',
        '127.0.0.1',
        '--port',
        String(webPort),
      ],
      {
        cwd: fileURLToPath(new URL('../../../../../apps/web', import.meta.url)),
        env: {
          ...process.env,
          OFFSCREEN_WEB_PROFILE: 'local-compat',
        },
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    exited = once(web, 'exit');
    let ready = false;
    // Production Next startup can exceed ten seconds on the supported slower
    // development laptop even after a successful build. Keep polling bounded,
    // but do not misclassify normal local startup as an integration failure.
    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        if ((await fetch(`${origin}/sign-in`)).ok) {
          ready = true;
          break;
        }
      } catch {
        /* server starting */
      }
      if (web.exitCode !== null) {
        throw new Error('Web server exited during startup');
      }
      await delay(200);
    }
    assert.ok(ready, 'Web server started');
    const login = await helpers.login({ userId: user.id });
    const cookie = requireCookie(login.headers);
    const otherLogin = await helpers.login({ userId: otherUser.id });
    const otherCookie = requireCookie(otherLogin.headers);
    await run({
      database,
      origin,
      apiOrigin: `http://127.0.0.1:${apiPort}`,
      capturedOutput: () => captured.join(''),
      auth,
      helpers,
      user,
      otherUser,
      ownerId: user.id,
      cookie,
      otherCookie,
      restartWorker,
      stopWorker,
      workerTaskQueue,
      workerErrors,
    });
  } finally {
    await release([
      () => {
        restoreCapture?.();
      },
      async () => {
        await stopWorker();
      },
      async () => {
        if (web) {
          web.kill();
          await exited;
        }
      },
      async () => {
        await database.db.$client.query(
          'DELETE FROM draft_opening WHERE draft_id IN (SELECT id FROM story_draft WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM outbox WHERE operation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM outbox WHERE operation_id IN (SELECT p.id FROM story_passage p JOIN story s ON s.id = p.story_id WHERE s.owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_resolution WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_scene_checkpoint WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_passage WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_control WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_item WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_document_commit WHERE story_id IN (SELECT id FROM story WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story WHERE owner_id = $1',
          [user.id],
        );
        // Only the disposable integration owner's artifacts; production retains billing evidence.
        await database.db.$client.query(
          'DELETE FROM storyteller_usage_allocation WHERE attempt_id IN (SELECT a.id FROM storyteller_attempt a JOIN generation g ON g.id = a.generation_id WHERE g.owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_attempt WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_operation WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_retry WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_publication WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_memory_exploration WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        // Disposable-owner teardown only. Production keeps these evidence rows
        // under RESTRICT; deleting them here is test cleanup, never a CASCADE.
        // OBS02 stage receipts, OBS03 prompt provenance, dispatch review
        // (+ decisions) and ENG03 capture rows (+ rearm) all reference generation.
        await database.db.$client.query(
          'DELETE FROM storyteller_execution_stage WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_prompt_provenance WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_dispatch_review_decision WHERE attempt_id IN (SELECT r.attempt_id FROM storyteller_dispatch_review r JOIN generation g ON g.id = r.generation_id WHERE g.owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_dispatch_review WHERE generation_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_context_capture_rearm WHERE capture_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM storyteller_context_capture WHERE capture_id IN (SELECT id FROM generation WHERE owner_id = $1)',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM generation WHERE owner_id = $1',
          [user.id],
        );
        await database.db.$client.query(
          'DELETE FROM story_draft WHERE owner_id = $1',
          [user.id],
        );
      },
      async () => {
        await helpers.deleteUser(otherUser.id);
        await helpers.deleteUser(user.id);
      },
      async () => {
        await app.close();
      },
      async () => {
        await database.close();
      },
    ]);
  }
}

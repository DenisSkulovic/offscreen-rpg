// The durable harness: the in-process harness plus the real Workflows on the Temporal test
// server (VERIFICATION.md, Durable). The Temporal CLI path is `TEMPORAL_CLI`.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { sql } from 'drizzle-orm';
import { Context } from '@temporalio/activity';
import { WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import {
  bundleWorkflowCode,
  Worker,
  type WorkflowBundleWithSourceMap,
} from '@temporalio/worker';
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createIllustrationActivities,
  createRecoveryActivities,
  StoryWorkflowClient,
} from '../../src/worker/index.js';
import {
  provision,
  type AttemptEnd,
  type DurableHarness,
  type ProvisionOptions,
  type ScriptedStoryteller,
} from './harness.js';

// The Workflow's source beside the constant's compiled file: Temporal bundles it for each run of a
// file, so a case never runs an earlier build.
const WORKFLOWS = attemptWorkflowsPath.replace(/\.js$/u, '.ts');
const RECOVERY_RUN_TIMEOUT_MS = 4_000;
const END_TIMEOUT_MS = 60_000;

function cliPath(): string {
  const cli = process.env.TEMPORAL_CLI;
  if (cli?.startsWith('/') !== true) {
    assert.fail('TEMPORAL_CLI is required (an absolute path)');
  }
  return cli;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** What the durable cases of one file share, since starting it takes longer than most cases. */
export interface TemporalHost {
  readonly env: TestWorkflowEnvironment;
  readonly workflowBundle: WorkflowBundleWithSourceMap;
  close(): Promise<void>;
}

/** Starts a Temporal test server and bundles the Workflows. */
export async function startTemporal(): Promise<TemporalHost> {
  const env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: cliPath() },
      ip: '127.0.0.1',
      ui: false,
      // A Worker killed while it holds a Workflow Task is replaced after this time, by default 10 s.
      extraArgs: [
        '--dynamic-config-value',
        'history.defaultWorkflowTaskTimeout="1s"',
      ],
    },
  });
  const close = () => env.teardown().catch(() => undefined);
  try {
    const workflowBundle = await bundleWorkflowCode({
      workflowsPath: WORKFLOWS,
    });
    return { env, workflowBundle, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** A harness of its own database and task queue on the file's Temporal server. */
export async function provisionDurable(
  { env, workflowBundle }: TemporalHost,
  options: ProvisionOptions = {},
): Promise<DurableHarness> {
  const taskQueue = `story-play-spec-${randomUUID()}`;
  // A command's start does nothing here (the case starts its attempt with `execute`, or leaves
  // it to recovery); a start made during a recovery pass is the real one.
  let recovering = false;
  let realStart: (attemptId: string) => Promise<void> = () => Promise.resolve();
  const h = await provision({
    ...options,
    startFails: false,
    startWith(attemptId) {
      if (recovering) {
        return realStart(attemptId);
      }
      return options.startFails === true
        ? Promise.reject(new Error('injected startAttempt failure'))
        : Promise.resolve();
    },
  });
  const namespace: string = env.namespace ?? 'default';
  const { config } = h.internals;
  const workflows = new StoryWorkflowClient(env.client, taskQueue);
  realStart = (attemptId) => workflows.startAttempt(attemptId);
  let lookupsFail = false;
  let stalls = false;
  const { illustrations } = config;
  // Recovery starts illustrations for real, where the in-process config only records the start.
  const recovery = createRecoveryActivities(
    createStoryPlayWorkerServices(
      {
        ...config,
        ...(illustrations && {
          illustrations: {
            ...illustrations,
            startIllustration: (job) => workflows.startIllustration(job),
          },
        }),
        lookupExecution: (attempt) =>
          lookupsFail
            ? Promise.reject(new Error('injected lookup failure'))
            : workflows.lookupExecution(attempt),
      },
      {},
    ).recovery,
  );
  const { imageJobs } = createStoryPlayWorkerServices(config, {});
  const activities = {
    ...(imageJobs && createIllustrationActivities(imageJobs)),
    ...createAttemptActivities(h.internals.passageWriter()),
    async recoveryPass() {
      if (stalls) {
        const { cancellationSignal, heartbeat } = Context.current();
        while (!cancellationSignal.aborted) {
          heartbeat();
          await sleep(200);
        }
        return;
      }
      await recovery.recoveryPass();
    },
  };

  let worker: Worker | undefined;
  let running: Promise<void> | undefined;
  const startWorker = async () => {
    worker = await Worker.create({
      connection: env.nativeConnection,
      namespace,
      taskQueue,
      workflowBundle,
      activities,
    });
    running = worker.run();
  };
  const stopWorker = async () => {
    worker?.shutdown();
    await running?.catch(() => undefined);
    worker = undefined;
    running = undefined;
  };
  await startWorker();

  const durable: DurableHarness = {
    ...h,
    async execute(attemptId: string, storyteller: ScriptedStoryteller) {
      h.internals.bind(storyteller);
      await realStart(attemptId);
    },
    async awaitEnd(attemptId: string): Promise<AttemptEnd> {
      const until = Date.now() + END_TIMEOUT_MS;
      while (Date.now() < until) {
        const { rows } = await h.db.execute<{
          state: string;
          failure_reason: string | null;
          passage: number | null;
        }>(
          sql`select a.state, a.failure_reason, s.published_passage as passage
                from story_attempt a join story_step s on s.id = a.step_id
               where a.id = ${attemptId}`,
        );
        const row = rows[0];
        if (row?.state === 'published' && row.passage !== null) {
          return { state: 'published', passage: row.passage };
        }
        if (row?.state === 'failed') {
          return { state: 'failed', reason: String(row.failure_reason) };
        }
        if (row?.state === 'fenced') {
          return { state: 'fenced' };
        }
        await sleep(50);
      }
      return { state: 'interrupted' };
    },
    async startIllustration(illustrationId: string) {
      const { rows } = await h.db.execute<{ job_id: string }>(
        sql`select job_id from story_illustration where id = ${illustrationId}`,
      );
      await workflows.startIllustration({
        illustrationId,
        jobId: rows[0]?.job_id ?? '',
      });
    },
    async awaitIllustration(illustrationId: string) {
      const until = Date.now() + END_TIMEOUT_MS;
      for (;;) {
        const { rows } = await h.db.execute<{
          state: string;
          failure: string | null;
          submission: string;
          request_id: string | null;
          object_key: string | null;
          width: number | null;
        }>(
          sql`select i.state, i.failure, j.submission, j.request_id,
                     case when j.state = 'delivered' then 'image-jobs/' || j.id end as object_key, j.width
                from story_illustration i join model_image_job j on j.id = i.job_id
               where i.id = ${illustrationId}`,
        );
        const row = rows[0];
        if (row !== undefined && row.state !== 'pending') {
          return {
            state: row.state,
            failure: row.failure,
            submission: row.submission,
            requestId: row.request_id,
            objectKey: row.object_key,
            width: row.width,
          };
        }
        if (Date.now() > until) {
          assert.fail('the illustration did not end in time');
        }
        await sleep(50);
      }
    },
    async runRecovery() {
      recovering = true;
      try {
        await env.client.workflow.execute('storyRecoveryWorkflow', {
          workflowId: `story-recovery-${crypto.randomUUID()}`,
          taskQueue,
          workflowRunTimeout: RECOVERY_RUN_TIMEOUT_MS,
        });
      } catch (error) {
        // A pass that overran its run timeout is the case SP-114 proves; the next pass runs.
        if (!(error instanceof WorkflowFailedError)) {
          throw error;
        }
      } finally {
        recovering = false;
      }
    },
    killWorker: stopWorker,
    restartWorker: startWorker,
    failLookups(fail) {
      lookupsFail = fail;
    },
    stallRecovery(stall) {
      stalls = stall;
    },
    recoveryRunTimeoutMs: RECOVERY_RUN_TIMEOUT_MS,
    async cleanup() {
      await stopWorker();
      await h.cleanup();
    },
  };
  return durable;
}

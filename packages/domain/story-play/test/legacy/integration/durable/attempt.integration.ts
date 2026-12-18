// W6-07 durable proof: one funded launch through the real attempt Workflow, Activities,
// payload converter and step invoker, on a local Temporal dev server and disposable
// PostgreSQL. Provider-free: the transport is scripted; funding, route and claim-check
// storage are test fixtures. Requires DB_TEST_ADMIN_URL and TEMPORAL_CLI (absolute path).
//   tsc -p tsconfig.test.json && node --test build/test/integration/durable/attempt.integration.js
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createStepInvoker,
  createTransport,
} from '@offscreen/models/execution';
import { Client } from '@temporalio/client';
import { launchStory } from '../../../../src/legacy/commands/launch.js';
import { quoteLaunch } from '../../../../src/legacy/commands/quotes.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../../src/legacy/execution/start.js';
import { createActivities } from '../../../../src/legacy/activities/index.js';
import { WRITER_EXECUTION } from '../../../../src/legacy/writing/run.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  SCRIPTED_DEV_AUTHORITY,
  SCRIPTED_DEV_RUNTIME,
  type Harness,
} from '../launch-admission.harness.js';
import {
  createDataConverter,
  KeyRing,
  logged,
  PASSAGE,
  script,
  sent,
  TASK_QUEUE,
  requireTemporalCli,
  TestWorkflowEnvironment,
  Worker,
} from './setup.js';

interface FailedTaskMarkers {
  readonly workflowTaskFailedEventAttributes?: unknown;
  readonly workflowTaskTimedOutEventAttributes?: unknown;
  readonly activityTaskFailedEventAttributes?: unknown;
  readonly activityTaskTimedOutEventAttributes?: unknown;
}

function isFailedHistoryEvent(event: FailedTaskMarkers): boolean {
  return Boolean(
    event.workflowTaskFailedEventAttributes ??
    event.workflowTaskTimedOutEventAttributes ??
    event.activityTaskFailedEventAttributes ??
    event.activityTaskTimedOutEventAttributes,
  );
}

let h: Harness;
let env: TestWorkflowEnvironment;
before(async () => {
  h = await createHarness();
  env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: requireTemporalCli() },
      ip: '127.0.0.1',
      ui: false,
    },
  });
});
after(async () => {
  await env.teardown();
  await h.close();
});

test('funded launch runs to a published opening on Temporal', async () => {
  const blobs = new Map<string, Uint8Array>();
  const namespace: string = env.namespace ?? 'default';
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'k1', key: randomBytes(32) } }),
    claimCheck: {
      namespace,
      storage: {
        putIfAbsent(key: string, bytes: Uint8Array, _contentType: string) {
          if (blobs.has(key)) {
            return Promise.resolve('already-exists' as const);
          }
          blobs.set(key, bytes.slice());
          return Promise.resolve('written' as const);
        },
        get(key: string) {
          const stored = blobs.get(key);
          assert.ok(stored, `missing claim-check blob ${key}`);
          return Promise.resolve(stored);
        },
      },
    },
  });
  const client = new Client({
    connection: env.connection,
    namespace,
    dataConverter,
  });
  const invoker = createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      script,
      baseURL: ROUTE.endpoint,
      endpointPath: '/chat/completions',
      maxRequestBytes: 2 * 1024 * 1024,
      maxResponseBytes: 8 * 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
    }),
    model: ROUTE.modelId,
    routing: {
      only: [ROUTE.providerId],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: {
      events: 200_000,
      textUnits: 1024 * 1024,
      metadataBytes: 512 * 1024,
      rawBytes: 8 * 1024 * 1024,
    },
  });
  const log = (message: string, error?: unknown) => {
    const detail = error instanceof Error ? (error.stack ?? error.message) : '';
    logged.push(`${message} ${detail}`);
  };
  const deps = {
    db: h.db,
    client,
    taskQueue: TASK_QUEUE,
    log,
    authority: h.deps().authority,
    invokers: { scripted: invoker },
  };
  const activities = createActivities(deps);
  const traced = Object.fromEntries(
    Object.entries(activities).map(([name, run]: [string, unknown]) => [
      name,
      async (input: unknown) => {
        try {
          if (typeof run !== 'function') {
            throw new Error(`${name} is not an activity function`);
          }
          const value: unknown = await Reflect.apply(run, undefined, [input]);
          logged.push(`${name} -> ${JSON.stringify(value).slice(0, 300)}`);
          return value;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          logged.push(`${name} !! ${message}`);
          throw error;
        }
      },
    ]),
  );

  const worker = await Worker.create({
    connection: env.nativeConnection,
    namespace,
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve('@offscreen/story-play/workflows'),
    dataConverter,
    activities: traced,
  });

  const player = await h.player();
  const quoted = await quoteLaunch(
    h.db,
    {
      authority: SCRIPTED_DEV_AUTHORITY,
      storyRuntime: SCRIPTED_DEV_RUNTIME,
      keys: KEYS,
      release: h.release,
    },
    player.actor,
    {
      kind: 'custom',
      premise: 'A bell under the tide.',
      profilePin: player.pin,
    },
  );
  assert.ok(quoted.status === 'quoted', JSON.stringify(quoted));
  const launched = await launchStory(h.db, h.deps(), player.actor, {
    launchId: quoted.launchId,
    selection: quoted.effectiveSelection,
    quoteToken: quoted.quoteToken,
  });
  assert.ok(launched.status === 'admitted', JSON.stringify(launched));

  const attempts = () =>
    h.rows<{
      id: string;
      purpose: string;
      status: string;
      failure: string | null;
    }>(
      `select a.id, m.purpose, a.status, a.failure_code as failure
         from story_play_attempt a join story_play_admission m on m.id = a.admission_id
        where m.story_id = $1 order by m.purpose`,
      [launched.storyId],
    );
  const report = async () =>
    [
      JSON.stringify(await attempts()),
      `sent=${sent.join()}`,
      ...h.errors,
      ...logged,
    ].join('\n');

  try {
    await worker.runUntil(async () => {
      await startAdmitted(launched, deps);
      assert.ok(launched.attemptId);
      const result = (id: string) =>
        client.workflow.getHandle(attemptWorkflowId(id)).result();
      await result(launched.attemptId);
      for (const attempt of await attempts()) {
        await result(attempt.id);
      }
    });

    // No retried or failed task or Activity, and both histories replay.
    for (const attempt of await attempts()) {
      const workflowId = attemptWorkflowId(attempt.id);
      const history = await client.workflow
        .getHandle(workflowId)
        .fetchHistory();
      const failed = (history.events ?? []).filter(isFailedHistoryEvent);
      assert.equal(failed.length, 0, `${attempt.purpose} has failed events`);
      // The stored, encrypted size, kept as evidence beside the Workflow's own budget.
      const { raw } = await client.workflow.getHandle(workflowId).describe();
      const bytes = Number(raw.workflowExecutionInfo?.historySizeBytes);
      console.log(`history ${attempt.purpose} bytes=${String(bytes)}`);
      assert.ok(bytes > 0 && bytes < WRITER_EXECUTION.maxHistoryBytes);
      await Worker.runReplayHistory(
        {
          workflowsPath: require.resolve('@offscreen/story-play/workflows'),
          dataConverter,
        },
        history,
        workflowId,
      );
    }
    for (const blob of blobs.values()) {
      assert.ok(!Buffer.from(blob).includes(PASSAGE), 'plaintext in storage');
    }

    assert.deepEqual(
      (await attempts()).map((a) => [a.purpose, a.status]),
      [
        ['initialization', 'published'],
        ['opening', 'published'],
      ],
    );
    assert.deepEqual(sent, ['initialization', 'opening']);
    const [counts] = await h.rows<Record<string, number>>(
      `select (select count(*)::int from story_publication where story_id = $1) as publications,
              (select count(*)::int from story_play_step s
                 join story_play_attempt a on a.id = s.attempt_id
                 join story_play_admission m on m.id = a.admission_id
                where m.story_id = $1) as steps,
              (select count(*)::int from usage_attempt
                where state = 'settled' and actual_usd = 0.000001) as settled,
              (select count(*)::int from usage_attempt) as sends,
              (select count(*)::int from usage_operation where closed_to_new_at is null) as open`,
      [launched.storyId],
    );
    assert.deepEqual(counts, {
      publications: 2,
      steps: 2,
      settled: 2,
      sends: 2,
      open: 0,
    });
    assert.ok(blobs.size > 0, 'nothing went through the claim check');
    assert.deepEqual(h.errors, []);
    assert.deepEqual(
      logged.filter((line) => line.startsWith('story play')),
      [],
    );
  } catch (error) {
    console.log(await report());
    throw error;
  }
});

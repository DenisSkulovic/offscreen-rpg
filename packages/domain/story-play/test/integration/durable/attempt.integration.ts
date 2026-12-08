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
import { defaultPayloadConverter } from '@temporalio/common';
import { launchStory } from '../../../src/commands/launch.js';
import { quoteLaunch } from '../../../src/commands/quotes.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../src/execution/start.js';
import {
  ATTEMPT_SEARCH_ATTRIBUTES,
  PURPOSE,
} from '../../../src/execution/visibility.js';
import { createActivities } from '../../../src/activities/index.js';
import { WRITER_EXECUTION } from '../../../src/writing/run.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  type Harness,
} from '../launch-admission.harness.js';
import {
  createDataConverter,
  KeyRing,
  logged,
  PASSAGE,
  POLICY,
  script,
  sent,
  TASK_QUEUE,
  TestWorkflowEnvironment,
  Worker,
} from './setup.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

let h: Harness;
let env: any;
before(async () => {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli?.startsWith('/'), 'TEMPORAL_CLI is required');
  h = await createHarness();
  env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: cli },
      ip: '127.0.0.1',
      ui: false,
      searchAttributes: ATTEMPT_SEARCH_ATTRIBUTES,
    },
  });
});
after(async () => {
  await env?.teardown();
  await h?.close();
});

test('funded launch runs to a published opening on Temporal', async () => {
  const blobs = new Map<string, Uint8Array>();
  const namespace: string = env.namespace ?? 'default';
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'k1', key: randomBytes(32) } }),
    claimCheck: {
      namespace,
      // Low, so step requests really travel through the claim check.
      thresholdBytes: 2_048,
      storage: {
        async putIfAbsent(key: string, bytes: Uint8Array) {
          if (blobs.has(key)) return 'already-exists';
          blobs.set(key, bytes.slice());
          return 'created';
        },
        async get(key: string) {
          return blobs.get(key)!;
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
    logged.push(`${message} ${(error as Error | undefined)?.stack ?? ''}`);
  };
  const deps = {
    db: h.db,
    client,
    taskQueue: TASK_QUEUE,
    log,
    policy: POLICY,
    funding: h.deps().funding,
    invoker,
  };
  const activities: Record<string, (input: unknown) => Promise<unknown>> =
    createActivities(deps) as never;
  // Activities fail with a sanitized type; keep which one failed for the report.
  const traced = Object.fromEntries(
    Object.entries(activities).map(([name, run]) => [
      name,
      async (input: unknown) => {
        try {
          const value = await run(input);
          logged.push(`${name} -> ${JSON.stringify(value)?.slice(0, 300)}`);
          return value;
        } catch (error) {
          logged.push(`${name} !! ${(error as Error).message}`);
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
    { policy: POLICY, keys: KEYS, release: h.release },
    player.actor,
    {
      kind: 'custom',
      premise: 'A bell under the tide.',
      profilePin: player.pin,
    } as never,
  );
  assert.ok(quoted.status === 'quoted', JSON.stringify(quoted));
  const launched = await launchStory(
    h.db,
    h.deps({ policy: POLICY }),
    player.actor,
    {
      launchId: quoted.launchId,
      selection: quoted.effectiveSelection,
      quoteToken: quoted.quoteToken,
    },
  );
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
      for (const attempt of await attempts()) await result(attempt.id);
      await client.workflow.execute('reconcileWorkflow', {
        workflowId: 'visibility-reconcile',
        taskQueue: TASK_QUEUE,
      });
    });

    // The operator's filters: the story's two attempts, as published, without the reconciler.
    const listed = async (query: string): Promise<string[]> => {
      for (let tries = 0; ; tries++) {
        const found: string[] = [];
        for await (const w of client.workflow.list({ query }))
          found.push(
            `${w.type}:${String(w.typedSearchAttributes.get(PURPOSE))}`,
          );
        // Visibility is written after the execution closes.
        if (found.length >= 2 || tries === 50) return found.sort();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    assert.deepEqual(
      await listed(
        `OffscreenStoryId='${launched.storyId}' and OffscreenOutcome='published'`,
      ),
      ['attemptWorkflow:initialization', 'attemptWorkflow:opening'],
    );
    assert.deepEqual(await listed("WorkflowType='attemptWorkflow'"), [
      'attemptWorkflow:initialization',
      'attemptWorkflow:opening',
    ]);

    // No retried or failed task or Activity, and both histories replay.
    for (const attempt of await attempts()) {
      const workflowId = attemptWorkflowId(attempt.id);
      const history = await client.workflow
        .getHandle(workflowId)
        .fetchHistory();
      const failed = history.events!.filter(
        (event: any) =>
          event.workflowTaskFailedEventAttributes ||
          event.workflowTaskTimedOutEventAttributes ||
          event.activityTaskFailedEventAttributes ||
          event.activityTaskTimedOutEventAttributes,
      );
      assert.equal(failed.length, 0, `${attempt.purpose} has failed events`);
      const summaries: unknown[] = [];
      for (const event of history.events!) {
        let payloads = [event.userMetadata?.summary].filter((p) => p != null);
        for (const codec of [...dataConverter.payloadCodecs].reverse())
          payloads = await codec.decode(payloads);
        summaries.push(
          ...payloads.map((p) => defaultPayloadConverter.fromPayload(p)),
        );
      }
      assert.deepEqual(summaries, [
        'model step 1',
        'tool call 0: submit_proposal',
      ]);
      // The stored, encrypted size, kept as evidence beside the Workflow's own budget.
      const { raw } = await client.workflow.getHandle(workflowId).describe();
      const bytes = Number(raw.workflowExecutionInfo?.historySizeBytes);
      console.log(`history ${attempt.purpose} bytes=${bytes}`);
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
    for (const blob of blobs.values())
      assert.ok(!Buffer.from(blob).includes(PASSAGE), 'plaintext in storage');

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

// W6-07 durable proof: one funded launch through the real attempt Workflow, Activities,
// payload converter and step invoker, on a local Temporal dev server and disposable
// PostgreSQL. Provider-free: the transport is scripted; funding, route and claim-check
// storage are test fixtures. Requires DB_TEST_ADMIN_URL and TEMPORAL_CLI (absolute path).
//   tsc -p tsconfig.test.json && node --test build/test/integration/durable/attempt.integration.js
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  createStepInvoker,
  createTransport,
} from '@offscreen/models/execution';
import { Client } from '@temporalio/client';
import { launchStory } from '../../../src/admission/launch.js';
import { quoteLaunch } from '../../../src/admission/quote.js';
import { writerAdmissionPolicy } from '../../../src/execution/writer-policy.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../src/execution/start.js';
import { createActivities } from '../../../src/worker.js';
import { REPO_ROOT } from '../../fixtures/starter.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  type Harness,
} from '../launch-admission.harness.js';

// The Worker, test server and payload converter are not dependencies of this package: they
// are loaded from the packages that own them.
/* eslint-disable @typescript-eslint/no-explicit-any */
const fromWorkerHost = createRequire(
  join(REPO_ROOT, 'apps/worker/package.json'),
);
const fromPayloads = createRequire(
  join(REPO_ROOT, 'packages/foundation/temporal-payloads/package.json'),
);
const { Worker } = fromWorkerHost('@temporalio/worker') as any;
const { createDataConverter, KeyRing } = fromWorkerHost(
  '@offscreen/temporal-payloads',
) as any;
const { TestWorkflowEnvironment } = fromPayloads('@temporalio/testing') as any;

// The harness's caps are below one real step quote; this route funds a whole turn.
const POLICY = writerAdmissionPolicy({
  ...ROUTE,
  capMicrousd: {
    initialization: '100000',
    opening: '100000',
    continuation: '100000',
  },
});
const TASK_QUEUE = 'w607-durable';
const PASSAGE = 'The bell rings once beneath the tide.';

const logged: string[] = [];
const sent: string[] = [];

/** One `submit_proposal` call, framed as the provider's completion stream. */
function script(wire: Uint8Array): Response {
  const request = JSON.parse(new TextDecoder().decode(wire));
  const submit = request.tools?.find(
    (t: any) => t.function.name === 'submit_proposal',
  );
  assert.ok(submit, 'submit_proposal is not offered');
  const opening = 'passage' in submit.function.parameters.properties;
  sent.push(opening ? 'opening' : 'initialization');
  const proposal = {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...(opening
      ? {
          passage: { kind: 'direct', text: PASSAGE },
          offeredIntentions: [
            { label: 'Go on', intent: 'Continue the scene.' },
          ],
        }
      : {}),
  };
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: ROUTE.modelId,
    provider: ROUTE.providerId,
  };
  const choice = (delta: unknown, finish: string | null) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: '' }, null),
    choice(
      {
        tool_calls: [
          {
            index: 0,
            id: `call-${sent.length}`,
            type: 'function',
            function: {
              name: 'submit_proposal',
              arguments: JSON.stringify(proposal),
            },
          },
        ],
      },
      null,
    ),
    choice({}, 'tool_calls'),
    {
      ...head,
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        cost: 0.000001,
      },
    },
  ];
  return new Response(
    `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`,
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
    },
  );
}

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
    routing: { only: [ROUTE.providerId], allow_fallbacks: false, zdr: true },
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
    });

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

// W6-07 recovery proof (DUR §6–§9): the real Workflow and Activities with a fault at one
// point. A "dead" Worker is an Activity that stops heartbeating and never returns, so the
// server's heartbeat timeout drives the Workflow, as after a killed process.
//   tsc -p tsconfig.test.json && node --test build/test/integration/durable/recovery.integration.js
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createStepInvoker,
  createTransport,
} from '@offscreen/models/execution';
import { Context } from '@temporalio/activity';
import { Client } from '@temporalio/client';
import { launchStory } from '../../../src/admission/launch.js';
import { quoteLaunch } from '../../../src/admission/quote.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../src/execution/start.js';
import { reconcile } from '../../../src/reconcile/reconcile.js';
import { deleteStoryExecutions } from '../../../src/reconcile/executions.js';
import { STEP_CUSTODY } from '../../../src/activities/generate-step.js';
import { createActivities } from '../../../src/worker.js';
import { createHarness, KEYS, ROUTE } from '../launch-admission.harness.js';
import {
  createDataConverter,
  KeyRing,
  POLICY,
  script,
  sent,
  TestWorkflowEnvironment,
  Worker,
} from './setup.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
let env: any;
before(async () => {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli?.startsWith('/'), 'TEMPORAL_CLI is required');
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
});

const dead = new WeakSet<Context>();
const hung: (() => void)[] = [];
/** The Activity's process is gone: no heartbeat, no further write, no answer. */
function die(): Promise<never> {
  dead.add(Context.current());
  return new Promise((_, reject) =>
    hung.push(() => reject(new Error('killed'))),
  );
}

interface Fault {
  readonly script?: (wire: Uint8Array) => Response | Promise<Response>;
  readonly custody?: Record<string, unknown>;
  readonly operations?: Record<string, unknown>;
}

async function rig(fault: Fault = {}) {
  sent.length = 0;
  const h = await createHarness();
  const queue = `w607-${randomUUID()}`;
  const blobs = new Map<string, Uint8Array>();
  const namespace: string = env.namespace ?? 'default';
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'k1', key: randomBytes(32) } }),
    claimCheck: {
      namespace,
      thresholdBytes: 2_048,
      storage: {
        async putIfAbsent(key: string, bytes: Uint8Array) {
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
      script: fault.script ?? script,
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
  const logged: string[] = [];
  const deps = {
    db: h.db,
    client,
    taskQueue: queue,
    log: (message: string, error?: unknown) =>
      void logged.push(`${message} ${(error as Error | undefined)?.message}`),
    policy: POLICY,
    funding: h.deps().funding,
    invoker,
  };
  const activities = createActivities({
    ...deps,
    custody: fault.custody as never,
    operations: fault.operations as never,
    runtime: () => {
      const context = Context.current();
      const { namespace: ns, workflowExecution } = context.info;
      return {
        run: {
          namespace: ns!,
          workflowId: workflowExecution!.workflowId,
          runId: workflowExecution!.runId,
        },
        signal: context.cancellationSignal,
        heartbeat: () => {
          if (!dead.has(context)) context.heartbeat();
        },
      };
    },
  });
  const worker = await Worker.create({
    connection: env.nativeConnection,
    namespace,
    taskQueue: queue,
    workflowsPath: require.resolve('@offscreen/story-play/workflows'),
    dataConverter,
    activities,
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
  const attemptId = launched.attemptId!;
  const handle = client.workflow.getHandle(attemptWorkflowId(attemptId));

  /** The first attempt, its money and steps, as stored. */
  const state = async () => {
    const [row] = await h.rows<Record<string, unknown>>(
      `select a.status, a.held_reason as held, a.failure_code as failure,
         (o.closed_to_new_at is not null) as closed,
         (select coalesce(json_agg(u.state || ':' || coalesce(u.actual_usd::text, '-')), '[]')
            from usage_attempt u where u.operation_id = o.id) as money,
         (select coalesce(json_agg(s.status || ':' || coalesce(s.reason, '-') order by s.ordinal), '[]')
            from story_play_step s where s.attempt_id = a.id) as steps,
         (select count(*)::int from story_publication p where p.admission_id = a.admission_id) as published
       from story_play_attempt a join usage_operation o on o.id = a.usage_operation_id
       where a.id = $1`,
      [attemptId],
    );
    return row!;
  };
  const run = async (body: () => Promise<void>) => {
    try {
      await worker.runUntil(async () => {
        try {
          await body();
        } finally {
          for (const release of hung.splice(0)) release();
        }
      });
    } catch (error) {
      console.log(await state(), sent, h.errors, logged);
      throw error;
    } finally {
      await h.close();
    }
  };
  const start = () => startAdmitted(launched, deps);
  return {
    h,
    deps,
    client,
    handle,
    launched,
    attemptId,
    state,
    start,
    run,
    logged,
  };
}

const report = (name: string, value: unknown) =>
  console.log(name, JSON.stringify(value), `sends=${sent.length}`);

test('1: Worker dies after the send, before settlement', async () => {
  const r = await rig({ custody: { storeResult: die } });
  await r.run(async () => {
    await r.start();
    await r.handle.result();
    const found = await r.state();
    report('case1', found);
    assert.equal(sent.length, 1);
    assert.deepEqual(
      [found.status, found.held, found.closed, found.money, found.published],
      ['held', 'unsettled_attempt', true, ['uncertain:-'], 0],
    );
    assert.equal((await reconcile(r.deps)).holdsResolved, 0);
    assert.equal((await r.state()).status, 'held');
    assert.equal(sent.length, 1);
  });
});

test('2: Worker dies after the reservation, before dispatch', async () => {
  let died = false;
  const r = await rig({
    custody: {
      authorizeStep: (
        ...args: Parameters<typeof STEP_CUSTODY.authorizeStep>
      ) => {
        if (died) return STEP_CUSTODY.authorizeStep(...args);
        died = true;
        return die();
      },
    },
  });
  await r.run(async () => {
    await r.start();
    await r.handle.result();
    const found = await r.state();
    report('case2', found);
    assert.equal(found.status, 'published');
    assert.deepEqual((found.money as string[]).sort(), [
      'released:-',
      'settled:0.000001',
    ]);
    assert.deepEqual((found.steps as string[])[0], 'failed:released_unsent');
    // The initialization sent once; the opening it admits is its own attempt.
    assert.equal(sent.filter((s) => s === 'initialization').length, 1);
  });
});

for (const [name, lost] of [
  [
    '3a: transport error after dispatch, no response',
    () => {
      throw new TypeError('socket hang up');
    },
  ],
  [
    '3b: response lost mid-stream after the effect id',
    () =>
      new Response('data: {"id":"gen-cut"', {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'x-generation-id': 'gen-cut',
        },
      }),
  ],
] as const) {
  test(name, async () => {
    const r = await rig({
      script: () => {
        sent.push('lost');
        return lost();
      },
    });
    await r.run(async () => {
      await r.start();
      await r.handle.result();
      const found = await r.state();
      report(name.slice(0, 2), found);
      assert.equal(sent.length, 1);
      assert.deepEqual(
        [found.status, found.closed, found.published],
        ['held', true, 0],
      );
      assert.match(
        (found.money as string[])[0]!,
        /^(uncertain|dispatch_committed):-$/,
      );
      assert.equal((await reconcile(r.deps)).holdsResolved, 0);
      assert.equal(sent.length, 1);
    });
  });
}

/** Past the reconciler's age threshold, without waiting for it. */
async function age(r: Awaited<ReturnType<typeof rig>>) {
  const db = await r.h.superuser();
  await db.query(
    `update story_play_attempt set start_requested_at = now() - interval '1 minute' where id = $1`,
    [r.attemptId],
  );
  await db.end();
}

// The fault is injected into the Workflow's Activities only; the reconciler passes here use
// the real operations.
for (const [name, operation, cancel] of [
  ['publish keeps failing after the seal', 'publishAttempt', false],
  ['close keeps failing after the seal', 'closeAttempt', false],
  ['cancelled after the seal', 'publishAttempt', true],
] as const) {
  test(`4: ${name}: competing reconcilers publish once`, async () => {
    const stop = (): Promise<unknown> => r.handle.cancel();
    const r = await rig({
      operations: {
        [operation]: async () => {
          if (cancel) await stop();
          throw new Error('database unavailable');
        },
      },
    });
    await r.run(async () => {
      await r.start();
      await r.handle.result().catch(() => undefined);
      const { status: execution } = await r.handle.describe();
      const stranded = await r.state();
      report(`case4 ${name} execution=${execution.name}`, stranded);
      assert.equal(stranded.status, 'sealed');
      assert.equal(stranded.published, 0);
      await age(r);
      const passes = await Promise.all([reconcile(r.deps), reconcile(r.deps)]);
      const found = await r.state();
      report(`case4 ${name} reconcile=${JSON.stringify(passes)}`, found);
      assert.deepEqual(
        [found.status, found.closed, found.money, found.published],
        ['published', true, ['settled:0.000001'], 1],
      );
      assert.equal(
        passes[0].sealsPublished + passes[1].sealsPublished,
        1,
        'published once',
      );
      assert.equal(sent.filter((s) => s === 'initialization').length, 1);
    });
  });
}

test('5: a lost start is started once by competing reconcilers', async () => {
  const r = await rig();
  await r.run(async () => {
    await r.h.superuser().then(async (db) => {
      await db.query(
        `update story_play_attempt set start_requested_at = now() - interval '1 minute' where id = $1`,
        [r.attemptId],
      );
      await db.end();
    });
    const passes = await Promise.all([reconcile(r.deps), reconcile(r.deps)]);
    await r.handle.result();
    const again = await reconcile(r.deps);
    const found = await r.state();
    report(`case5 ${JSON.stringify([...passes, again])}`, found);
    assert.equal(found.status, 'published');
    assert.deepEqual(found.money, ['settled:0.000001']);
    assert.equal(sent.filter((s) => s === 'initialization').length, 1);
  });
});

for (const how of ['cancel', 'erasure'] as const) {
  test(`6: ${how} while the send is in flight`, async () => {
    let inFlight!: () => void;
    const sending = new Promise<void>((resolve) => (inFlight = resolve));
    let end: (() => void) | undefined;
    const r = await rig({
      script: () =>
        new Promise<Response>((_, reject) => {
          sent.push('in-flight');
          end = () => reject(new TypeError('aborted'));
          inFlight();
        }),
    });
    await r.run(async () => {
      await r.start();
      await sending;
      if (how === 'cancel') await r.handle.cancel();
      else
        report(
          'case6 erasure',
          await deleteStoryExecutions(r.client, r.h.db, r.launched.storyId),
        );
      await r.handle.result().catch(() => undefined);
      end?.();
      const found = await r.state();
      report(`case6 ${how}`, found);
      assert.equal(sent.length, 1);
      assert.equal(found.closed, true);
      assert.equal(found.status, 'held');
      assert.equal(found.published, 0);
      assert.match(
        (found.money as string[])[0]!,
        /^(uncertain|dispatch_committed):-$/,
      );
      if (how === 'erasure') {
        const pass = await reconcile(r.deps);
        assert.equal(pass.executionsDeleted, 1);
        // The server deletes asynchronously.
        let gone = false;
        for (let i = 0; i < 600 && !gone; i++) {
          gone = await r.handle.describe().then(
            () => false,
            () => true,
          );
          if (!gone) await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.ok(
          gone,
          `still described: ${(await r.handle.describe().catch(() => null))?.status.name}`,
        );
      }
    });
  });
}

test('4: the close keeps failing with no seal: reconcile holds it', async () => {
  const r = await rig({
    script: () => {
      sent.push('lost');
      throw new TypeError('socket hang up');
    },
    operations: {
      closeAttempt: () => Promise.reject(new Error('database unavailable')),
    },
  });
  await r.run(async () => {
    await r.start();
    await assert.rejects(r.handle.result());
    const stranded = await r.state();
    assert.deepEqual(
      [stranded.status, stranded.closed, stranded.money],
      ['running', false, ['uncertain:-']],
    );
    await age(r);
    const passes = await Promise.all([reconcile(r.deps), reconcile(r.deps)]);
    const found = await r.state();
    report(`case4 running reconcile=${JSON.stringify(passes)}`, found);
    assert.deepEqual(
      [found.status, found.held, found.closed, found.money, found.published],
      ['held', 'unsettled_attempt', true, ['uncertain:-'], 0],
    );
    assert.equal(sent.length, 1);
    const [count] = await r.h.rows<{ n: number }>(
      'select count(*)::int as n from story_play_attempt',
    );
    assert.equal(count!.n, 1, 'no new attempt');
  });
});

test('4: an open execution is left alone', async () => {
  let release!: () => void;
  let inFlight!: () => void;
  const sending = new Promise<void>((resolve) => (inFlight = resolve));
  const r = await rig({
    script: async (wire) => {
      inFlight();
      await new Promise<void>((resolve) => (release = resolve));
      return script(wire);
    },
  });
  await r.run(async () => {
    await r.start();
    await sending;
    await age(r);
    const during = await r.state();
    const pass = await reconcile(r.deps);
    assert.deepEqual(
      [pass.attemptsClosed, pass.sealsPublished, pass.failed],
      [0, 0, 0],
    );
    assert.deepEqual(await r.state(), during);
    assert.equal(during.closed, false);
    release();
    await r.handle.result();
    assert.equal((await r.state()).status, 'published');
  });
});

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
import type { StepInvoker } from '@offscreen/models/execution';
import { Context } from '@temporalio/activity';
import { Client } from '@temporalio/client';
import { launchStory } from '../../../../src/legacy/commands/launch.js';
import { quoteLaunch } from '../../../../src/legacy/commands/quotes.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../../src/legacy/execution/start.js';
import { reconcile } from '../../../../src/legacy/execution/recovery/reconcile.js';
import { deleteStoryExecutions } from '../../../../src/legacy/execution/recovery/erasure.js';
import { STEP_CUSTODY } from '../../../../src/legacy/writing/steps/generate-step.js';
import {
  createActivities,
  type StoryPlayActivityDeps,
} from '../../../../src/legacy/activities/index.js';
import type { StoryPlayActivities } from '../../../../src/legacy/activities/types.js';
import { eraseContent } from '../../../../src/legacy/content/erase.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  SCRIPTED_DEV_AUTHORITY,
  SCRIPTED_DEV_RUNTIME,
} from '../launch-admission.harness.js';
import { headRow } from '../../../fixtures/rows.js';
import {
  completion,
  createDataConverter,
  KeyRing,
  script,
  sent,
  requireTemporalCli,
  TestWorkflowEnvironment,
  Worker,
} from './setup.js';

interface AttemptStateRow extends Record<string, unknown> {
  readonly status: string;
  readonly held: string | null;
  readonly failure: string | null;
  readonly closed: boolean;
  readonly money: string[];
  readonly steps: string[];
  readonly published: number;
}

let env: TestWorkflowEnvironment;
before(async () => {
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
});

const dead = new WeakSet<Context>();
const hung: (() => void)[] = [];
/** The Activity's process is gone: no heartbeat, no further write, no answer. */
function die(): Promise<never> {
  dead.add(Context.current());
  return new Promise((_, reject) =>
    hung.push(() => {
      reject(new Error('killed'));
    }),
  );
}

type NativeResult = Awaited<ReturnType<StepInvoker['invokeNative']>>;

interface Fault {
  readonly script?: (wire: Uint8Array) => Response | Promise<Response>;
  readonly custody?: StoryPlayActivityDeps['custody'];
  readonly operations?: StoryPlayActivityDeps['operations'];
  /** Wraps the Activities; `fresh` builds a set with nothing cached, as another Worker has. */
  readonly activities?: (
    first: StoryPlayActivities,
    fresh: () => StoryPlayActivities,
  ) => StoryPlayActivities;
  /** Changes what the invoker returns for each step, for example an unconfirmed cleanup. */
  readonly native?: (result: NativeResult) => NativeResult;
  /** Sees each Activity's cancellation signal. */
  readonly signal?: (activity: string, signal: AbortSignal) => void;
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
      storage: {
        putIfAbsent(key: string, bytes: Uint8Array, _contentType: string) {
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
      script: fault.script ?? script,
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
  if (fault.native !== undefined) {
    const invokeNative = invoker.invokeNative.bind(invoker);
    const change = fault.native;
    invoker.invokeNative = async (request, ctx) =>
      change({ ...(await invokeNative(request, ctx)) });
  }
  const logged: string[] = [];
  const deps = {
    db: h.db,
    client,
    taskQueue: queue,
    log: (message: string, error?: unknown) => {
      let detail = '';
      if (error instanceof Error) {
        detail = error.message;
      } else if (typeof error === 'string') {
        detail = error;
      } else if (error !== undefined) {
        detail = JSON.stringify(error);
      }
      logged.push(`${message} ${detail}`);
    },
    authority: h.deps().authority,
    invokers: { scripted: invoker },
  };
  const fresh = (): StoryPlayActivities =>
    createActivities({
      ...deps,
      ...(fault.custody === undefined ? {} : { custody: fault.custody }),
      ...(fault.operations === undefined
        ? {}
        : { operations: fault.operations }),
      runtime: () => {
        const context = Context.current();
        const {
          namespace: ns,
          workflowExecution,
          activityType,
          startToCloseTimeoutMs,
          scheduledTimestampMs,
          scheduleToCloseTimeoutMs,
        } = context.info;
        assert.ok(workflowExecution, 'activity is not bound to a workflow');
        fault.signal?.(activityType, context.cancellationSignal);
        return {
          run: {
            namespace: ns,
            workflowId: workflowExecution.workflowId,
            runId: workflowExecution.runId,
          },
          signal: context.cancellationSignal,
          startToCloseTimeoutMs,
          scheduledTimestampMs,
          scheduleToCloseTimeoutMs,
          heartbeat: () => {
            if (!dead.has(context)) {
              context.heartbeat();
            }
          },
        };
      },
    });
  const first = fresh();
  const activities = fault.activities?.(first, fresh) ?? first;
  const worker = await Worker.create({
    connection: env.nativeConnection,
    namespace,
    taskQueue: queue,
    workflowsPath: require.resolve('@offscreen/story-play/workflows'),
    dataConverter,
    activities,
    // So that a cancellation reaches an Activity at its next heartbeat.
    maxHeartbeatThrottleInterval: '1 second',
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
  assert.ok(launched.attemptId, 'launch admitted without attempt id');
  const attemptId = launched.attemptId;
  const handle = client.workflow.getHandle(attemptWorkflowId(attemptId));

  /** The first attempt, its money and steps, as stored. */
  const state = async (): Promise<AttemptStateRow> => {
    return headRow(
      await h.rows<AttemptStateRow>(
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
      ),
      'attempt state',
    );
  };
  const run = async (body: () => Promise<void>) => {
    try {
      await worker.runUntil(async () => {
        try {
          await body();
        } finally {
          for (const release of hung.splice(0)) {
            release();
          }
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

const report = (name: string, value: unknown) => {
  console.log(name, JSON.stringify(value), `sends=${String(sent.length)}`);
};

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

test('11: an unconfirmed cleanup is charged and recovered as failed after a lost settlement acknowledgement', async () => {
  const r = await rig({
    native: (result) => ({ ...result, cleanup: 'unconfirmed' }),
    custody: {
      settleStep: async (
        ...args: Parameters<typeof STEP_CUSTODY.settleStep>
      ) => {
        await STEP_CUSTODY.settleStep(...args);
        return die();
      },
    },
  });
  await r.run(async () => {
    await r.start();
    await r.handle.result();
    const found = await r.state();
    report('case11', found);
    assert.equal(sent.length, 1, 'no resend');
    assert.deepEqual(found.steps[0], 'failed:cleanup-unconfirmed');
    assert.ok(
      found.money.some((m) => m.startsWith('settled:') && m !== 'settled:-'),
      `the charge is settled: ${JSON.stringify(found.money)}`,
    );
    assert.equal(found.published, 0);
  });
});

test('2: Worker dies after the reservation, before dispatch', async () => {
  let died = false;
  const r = await rig({
    custody: {
      authorizeStep: (
        ...args: Parameters<typeof STEP_CUSTODY.authorizeStep>
      ) => {
        if (died) {
          return STEP_CUSTODY.authorizeStep(...args);
        }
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
    assert.deepEqual(found.money.sort(), ['released:-', 'settled:0.000001']);
    assert.deepEqual(found.steps[0], 'failed:released_unsent');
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
      const firstMoney = found.money[0];
      assert.ok(firstMoney !== undefined, 'expected usage money row');
      assert.match(firstMoney, /^(uncertain|dispatch_committed):-$/);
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
          if (cancel) {
            await stop();
          }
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
    let inFlight: (() => void) | undefined;
    const sending = new Promise<void>((resolve) => {
      inFlight = resolve;
    });
    let end: (() => void) | undefined;
    const r = await rig({
      script: () =>
        new Promise<Response>((_, reject) => {
          sent.push('in-flight');
          end = () => {
            reject(new TypeError('aborted'));
          };
          assert.ok(inFlight);
          inFlight();
        }),
    });
    await r.run(async () => {
      await r.start();
      await sending;
      if (how === 'cancel') {
        await r.handle.cancel();
      } else
      // Still running: asked to cancel, and the marker stays.
      {
        assert.deepEqual(
          await deleteStoryExecutions(r.client, r.h.db, r.launched.storyId),
          { deleted: 0, pending: 1 },
        );
      }
      await r.handle.result().catch(() => undefined);
      assert.ok(end);
      end();
      const found = await r.state();
      report(`case6 ${how}`, found);
      assert.equal(sent.length, 1);
      assert.equal(found.closed, true);
      assert.equal(found.status, 'held');
      assert.equal(found.published, 0);
      const firstMoney = found.money[0];
      assert.ok(firstMoney !== undefined, 'expected usage money row');
      assert.match(firstMoney, /^(uncertain|dispatch_committed):-$/);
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
          if (!gone) {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
        const described = await r.handle.describe().catch(() => null);
        const statusName = described?.status.name ?? 'missing';
        assert.ok(gone, `still described: ${statusName}`);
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
    const count = headRow(
      await r.h.rows<{ n: number }>(
        'select count(*)::int as n from story_play_attempt',
      ),
      'attempt count',
    );
    assert.equal(count.n, 1, 'no new attempt');
  });
});

test('4: an open execution is left alone', async () => {
  let release: (() => void) | undefined;
  let inFlight: (() => void) | undefined;
  const sending = new Promise<void>((resolve) => {
    inFlight = resolve;
  });
  const r = await rig({
    script: async (wire) => {
      assert.ok(inFlight);
      inFlight();
      await new Promise<void>((resolve) => {
        release = resolve;
      });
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
    assert.ok(release, 'script never reached release');
    release();
    await r.handle.result();
    assert.equal((await r.state()).status, 'published');
  });
});

interface ToolCall {
  readonly name: string;
  readonly outcome: string;
}

/**
 * A script that plays `batches` as the first completions and then submits as usual, and an
 * `activities` wrapper that runs every tool call on a cold set and notes its outcome.
 */
function coldWriter(
  batches: Parameters<typeof completion>[0][],
  afterCall: (toolName: string) => void = () => undefined,
) {
  const calls: ToolCall[] = [];
  const plan = [...batches];
  return {
    calls,
    script: (wire: Uint8Array) => {
      const next = plan.shift();
      if (!next) {
        return script(wire);
      }
      sent.push('tools');
      return completion(next);
    },
    activities: (
      first: StoryPlayActivities,
      fresh: () => StoryPlayActivities,
    ): StoryPlayActivities => ({
      ...first,
      invokeTool: async (input) => {
        const result = await fresh().invokeTool(input);
        const { toolName } = input.call;
        calls.push({ name: toolName, outcome: result.outcome.kind });
        afterCall(toolName);
        return result;
      },
      seal: (input) => fresh().seal(input),
    }),
  };
}

const FILE = '/story/a.md';
const write = {
  name: 'write_file',
  input: { path: FILE, content: 'alpha\n' },
};
const read = { name: 'read_file', input: { path: FILE } };
const list = { name: 'list_files', input: { path: '/story' } };
const edit = (from: string, to: string) => ({
  name: 'edit_file',
  input: { path: FILE, old_string: from, new_string: to },
});

test('7: what was read reaches a cold Worker, and only a read permits an edit', async () => {
  const writer = coldWriter([
    [write],
    [list, edit('alpha', 'beta')],
    [read, edit('alpha', 'beta'), edit('beta', 'gamma')],
  ]);
  const r = await rig(writer);
  await r.run(async () => {
    await r.start();
    await r.handle.result();
    assert.deepEqual(writer.calls, [
      { name: 'write_file', outcome: 'ok' },
      { name: 'list_files', outcome: 'ok' },
      { name: 'edit_file', outcome: 'recoverable' },
      { name: 'read_file', outcome: 'ok' },
      { name: 'edit_file', outcome: 'ok' },
      // The edit used up the read.
      { name: 'edit_file', outcome: 'recoverable' },
    ]);
    assert.equal((await r.state()).status, 'published');
  });
});

test('8: a read whose answer is lost fails the turn with no effect left open', async () => {
  const writer = coldWriter(
    [[write], [read, edit('alpha', 'beta')]],
    (name) => {
      if (name === 'read_file') {
        throw new Error('answer lost');
      }
    },
  );
  const r = await rig(writer);
  await r.run(async () => {
    await r.start();
    await r.handle.result();
    const found = await r.state();
    report('case8', found);
    assert.deepEqual(
      writer.calls.map((call) => call.name),
      ['write_file', 'read_file'],
    );
    assert.deepEqual(
      [found.status, found.closed, found.published],
      ['failed_known', true, 0],
    );
  });
});

test('9: an erasure elsewhere while the send is in flight: charged, nothing kept', async () => {
  let inFlight: (() => void) | undefined;
  const sending = new Promise<void>((resolve) => {
    inFlight = resolve;
  });
  let answer: (() => void) | undefined;
  const r = await rig({
    script: async (wire) => {
      assert.ok(inFlight);
      inFlight();
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      return script(wire);
    },
  });
  await r.run(async () => {
    await r.start();
    await sending;
    // A body the working set does not hold: only the marker stops the attempt.
    const content = headRow(
      await r.h.rows<{ digest: string }>(
        `select digest from story_play_content
        where story_id = $1 and erased_at is null limit 1`,
        [r.launched.storyId],
      ),
      'story content digest',
    );
    await eraseContent(r.h.db, r.launched.storyId, content.digest);
    assert.ok(answer, 'script never reached answer release');
    answer();
    await r.handle.result();
    const found = await r.state();
    report('case9', found);
    assert.deepEqual(
      [found.status, found.failure, found.closed, found.published],
      ['failed_known', 'content-erased', true, 0],
    );
    assert.deepEqual(found.money, ['settled:0.000001']);
    assert.deepEqual(found.steps, ['failed:content-erased']);
    assert.equal(sent.length, 1);
    assert.equal((await reconcile(r.deps)).executionsDeleted, 1);
  });
});

test('10: cancelled while the seal waits for a lock: nothing is sealed or published', async () => {
  let started: (() => void) | undefined;
  const sealing = new Promise<void>((resolve) => {
    started = resolve;
  });
  let cancelled: (() => void) | undefined;
  const signalled = new Promise<void>((resolve) => {
    cancelled = resolve;
  });
  let unlock: (() => Promise<void>) | undefined;
  const r = await rig({
    signal: (activity, signal) => {
      if (activity === 'seal') {
        signal.addEventListener('abort', () => {
          if (cancelled !== undefined) {
            cancelled();
          }
        });
      }
    },
    activities: (first) => ({
      ...first,
      seal: async (input) => {
        // Holds the working set's row, which the seal transaction locks before it writes.
        const db = await r.h.superuser();
        await db.query('begin');
        await db.query(
          'select 1 from working_set where attempt_id = $1 for update',
          [input.attemptId],
        );
        unlock = async () => {
          await db.query('rollback');
          await db.end();
        };
        const running = first.seal(input);
        assert.ok(started);
        started();
        return running;
      },
    }),
  });
  await r.run(async () => {
    try {
      await r.start();
      await sealing;
      await r.handle.cancel();
      await signalled;
    } finally {
      // At once: the seal's own lock wait is limited to 10 seconds.
      await unlock?.();
    }
    await r.handle.result().catch(() => undefined);
    const found = await r.state();
    report('case10', found);
    assert.deepEqual(
      [found.status, found.closed, found.published],
      ['failed_known', true, 0],
    );
    assert.deepEqual(found.money, ['settled:0.000001']);
    const receipts = headRow(
      await r.h.rows<{ n: number }>(
        `select count(*)::int as n from working_receipt w
         join working_set s on s.id = w.working_set_id where s.attempt_id = $1`,
        [r.attemptId],
      ),
      'working receipts',
    );
    assert.equal(receipts.n, 0);
    assert.equal(sent.length, 1);
  });
});

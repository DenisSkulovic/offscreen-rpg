// D06 N04 T00 focused regressions (deferred promises, injected clock/timers; no network, Temporal or database):
// (1) the Temporal client adapter enforces the remaining ABSOLUTE RPC budget across sequential SDK calls and tracks
// actual settlement; (2) the launcher never closes a client/host/database underneath a setup, scenario or borrower that
// did not ACTUALLY settle, and closes each exactly once, late, when it does.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import test from 'node:test';
import {
  createInventory,
  createTemporalClientAdapter,
  encodeStartBytes,
} from './story-execution-qualification.mjs';
import { createRunCustody } from './story-execution-fixture/composition.mjs';

const journal = { intent: () => 1, outcome: () => 1 };
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setImmediate(r));

function clock() {
  let t = 1_000_000;
  const pending = [];
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
      for (const p of [...pending])
        if (p.at <= t && !p.done) {
          p.done = true;
          p.fn();
        }
    },
    timers: {
      setTimer: (fn, ms) => {
        const p = { fn, at: t + ms, ms, done: false };
        pending.push(p);
        return p;
      },
      clearTimer: (p) => {
        if (p) p.done = true;
      },
    },
    pending,
  };
}

const WF = 'wf-1';
const RUN = 'run-1';
function ownedAdapter(c, client) {
  const inventory = createInventory(journal);
  const args = ['a'];
  const e = inventory.recordIntent(
    {
      scenarioId: 's',
      kind: 'relay',
      workflowId: WF,
      type: 'T',
      queue: 'q',
      namespaceId: 'ns',
    },
    { startBytes: encodeStartBytes(args) },
  );
  inventory.settle(e, 'accepted', RUN);
  const adapter = createTemporalClientAdapter({
    client,
    inventory,
    namespace: 'name',
    namespaceId: 'ns',
    now: c.now,
    timers: c.timers,
  });
  return { adapter, inventory };
}

test('describe: each sequential SDK call is clipped to the REMAINING absolute budget and an expired budget refuses the next RPC', async () => {
  const c = clock();
  const first = deferred();
  let historyCalls = 0;
  const client = {
    workflow: { getHandle: () => ({ describe: () => first.promise }) },
    workflowService: {
      getWorkflowExecutionHistory: async () => {
        historyCalls += 1;
        return {};
      },
    },
  };
  const { adapter } = ownedAdapter(c, client);
  const end = c.now() + 6000;
  const call = adapter.describe(WF, RUN, 5000, end);
  const caught = call.then(
    () => 'resolved',
    (e) => e.message,
  );
  await tick();
  assert.equal(c.pending.at(-1).ms, 5000, 'first RPC capped at 5 s');
  c.advance(5000); // the hung describe hits its cap
  assert.equal(await caught, 'adapter: rpc deadline');
  assert.equal(historyCalls, 0, 'the following RPC never ran');
  assert.equal(
    adapter.pendingRpcs(),
    1,
    'the actual SDK promise is still tracked',
  );
  let settled = false;
  const waiting = adapter.settled().then(() => {
    settled = true;
  });
  await tick();
  assert.equal(settled, false, 'a raced timeout is not settlement');
  first.resolve({});
  await waiting;
  assert.equal(adapter.pendingRpcs(), 0);
  // budget gone: any further RPC is refused without touching the SDK
  await assert.rejects(
    () => adapter.describe(WF, RUN, 5000, c.now() - 1),
    /rpc budget expired/,
  );
  await assert.rejects(
    () => adapter.terminate(WF, RUN, c.now() - 1),
    /rpc budget expired/,
  );
  await assert.rejects(
    () => adapter.describeNamespace(c.now() - 1),
    /rpc budget expired/,
  );
});

test('describe then first-event verification share one deadline: the second RPC gets only what is left', async () => {
  const c = clock();
  let describeResolved;
  const client = {
    workflow: {
      getHandle: () => ({
        describe: () =>
          new Promise((resolve) => {
            describeResolved = resolve;
          }),
      }),
    },
    workflowService: {
      getWorkflowExecutionHistory: () => new Promise(() => {}),
    },
  };
  const { adapter } = ownedAdapter(c, client);
  const end = c.now() + 6000;
  const out = adapter.describe(WF, RUN, 5000, end).catch((e) => e.message);
  await tick();
  c.advance(4500);
  describeResolved({
    workflowId: WF,
    runId: RUN,
    type: 'T',
    status: { name: 'RUNNING' },
  });
  await tick();
  await tick();
  assert.equal(
    c.pending.at(-1).ms,
    1500,
    'second RPC clipped to the remaining 1.5 s, not a fresh 5 s',
  );
  c.advance(1500);
  assert.equal(await out, 'adapter: rpc deadline');
});

test('SDK abort signal and deadline are applied to the connection when it supports them', async () => {
  const c = clock();
  const seen = [];
  const connection = {
    withDeadline: (deadline, fn) => {
      seen.push(['deadline', deadline - c.now()]);
      return fn();
    },
    withAbortSignal: (signal, fn) => {
      seen.push(['signal', signal.aborted]);
      signal.addEventListener('abort', () => seen.push(['aborted']));
      return fn();
    },
  };
  const never = new Promise(() => {});
  const client = {
    connection,
    workflow: { getHandle: () => ({ terminate: () => never }) },
    workflowService: {},
  };
  const { adapter } = ownedAdapter(c, client);
  const out = adapter
    .terminate(WF, RUN, c.now() + 9000)
    .catch((e) => e.message);
  await tick();
  c.advance(5000);
  assert.equal(await out, 'adapter: rpc deadline');
  assert.deepEqual(seen, [['deadline', 5000], ['signal', false], ['aborted']]);
});

test('cleanup recheck: a lost admission refuses the terminate mutation and leaves the Run unresolved', async () => {
  const c = clock();
  const inventory = createInventory(journal);
  const e = inventory.recordIntent({
    scenarioId: 's',
    kind: 'relay',
    workflowId: WF,
    type: 'T',
    queue: 'q',
    namespaceId: 'ns',
  });
  inventory.settle(e, 'accepted', RUN);
  let admitted = true;
  const calls = [];
  const client = {
    describe: async () => ({ verified: true, status: 'running' }),
    terminate: async () => {
      calls.push('terminate');
    },
    settled: async () => {},
  };
  const custody = createRunCustody({
    journal,
    scenarioId: 's',
    namespace: { id: 'ns' },
    registration: {},
    bundleSha: 'x',
    host: {},
    inventory,
    client,
    recheck: () => {
      if (!admitted) throw new Error('admission lost');
    },
    canTerminate: true,
    now: c.now,
    timers: c.timers,
    pause: async () => {},
  });
  admitted = false;
  const res = await custody.shutdown();
  assert.deepEqual(
    calls,
    [],
    'no cleanup mutation after the admission was lost',
  );
  assert.equal(res.settled, false);
  assert.equal(res.remoteSettled, false);
});

test('cleanup settles through client.settled(): an actual pending RPC blocks local close', async () => {
  const c = clock();
  const inventory = createInventory(journal);
  const hold = deferred();
  const client = { settled: () => hold.promise };
  const custody = createRunCustody({
    journal,
    scenarioId: 's',
    namespace: { id: 'ns' },
    registration: {},
    bundleSha: 'x',
    host: {},
    inventory,
    client,
    now: c.now,
    timers: c.timers,
    pause: async () => {},
  });
  const done = custody.shutdown({ deadlineMs: 1000 });
  await tick();
  c.advance(1000);
  const res = await done;
  assert.equal(res.localSettled, false);
  hold.resolve();
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FoundationState } from '../dist/src/foundation/health/state.js';
import { OperationGate } from '../dist/src/foundation/http/operation-gate.js';
import { createRpcScope } from '../dist/src/foundation/http/rpc-scope.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeTimers() {
  const all = [];
  return {
    all,
    set(fn, ms) {
      const handle = { fn, ms, cleared: false, fired: false };
      all.push(handle);
      return handle;
    },
    clear(handle) {
      handle.cleared = true;
    },
    live: () => all.filter((t) => !t.cleared && !t.fired),
    fireMs(ms) {
      const handle = all.find((t) => t.ms === ms && !t.cleared && !t.fired);
      assert.ok(handle, `no live timer of ${ms}ms`);
      handle.fired = true;
      handle.fn();
    },
  };
}

function fakeConnection() {
  const c = {
    signals: [],
    deadlines: [],
    calls: 0,
    withAbortSignal(signal, fn) {
      c.signals.push(signal);
      return fn();
    },
    withDeadline(deadline, fn) {
      c.deadlines.push(deadline);
      return fn();
    },
  };
  return c;
}

function rig() {
  const mono = { t: 0 };
  const wall = { t: 1_700_000_000_000 };
  const state = new FoundationState(() => mono.t);
  state.markServing();
  state.noteProbeStarted();
  state.recordProbeSuccess();
  const shutdowns = [];
  const gate = new OperationGate(state, () => shutdowns.push(mono.t));
  const timers = fakeTimers();
  const connection = fakeConnection();
  const scope = (permit, extra = {}) =>
    createRpcScope({
      permit,
      connection,
      monotonicNow: () => mono.t,
      wallNow: () => wall.t,
      timers,
      ...extra,
    });
  const acquire = (kind) => {
    const r = gate.tryAcquire(kind);
    assert.equal(r.ok, true);
    return r.permit;
  };
  return { mono, wall, state, gate, shutdowns, timers, connection, scope, acquire };
}

test('admission: submit 2 and read 6 are independent, 429 refuses before any effect', () => {
  const { gate } = rig();
  let effects = 0;
  const admit = (kind) => {
    const r = gate.tryAcquire(kind);
    if (r.ok) effects += 1;
    return r;
  };
  assert.equal(admit('submit').ok, true);
  assert.equal(admit('submit').ok, true);
  const busySubmit = admit('submit');
  assert.equal(busySubmit.ok, false);
  assert.equal(busySubmit.status, 429);
  assert.equal(busySubmit.code, 'admission-busy');
  assert.equal(effects, 2);
  for (let i = 0; i < 6; i += 1) assert.equal(admit('read').ok, true, `read ${i}`);
  const busyRead = admit('read');
  assert.equal(busyRead.status, 429);
  assert.equal(effects, 8);
  assert.deepEqual(gate.active(), { submit: 2, read: 6, probe: 0 });
});

test('admission: permit releases only after chain and tracked promise settle; frees a slot', async () => {
  const { gate, acquire } = rig();
  const p1 = acquire('submit');
  acquire('submit');
  assert.equal(gate.tryAcquire('submit').status, 429);
  const chain = deferred();
  const tracked = deferred();
  p1.track(tracked.promise);
  p1.settleWith(chain.promise);
  chain.resolve();
  await tick();
  assert.equal(p1.released, false, 'tracked promise still pending');
  tracked.resolve();
  await tick();
  assert.equal(p1.released, true);
  assert.equal(gate.active().submit, 1);
  assert.equal(gate.tryAcquire('submit').ok, true);
});

test('readiness: unknown, stale, failed probe and failed phase are not-ready', () => {
  const mono = { t: 0 };
  const state = new FoundationState(() => mono.t);
  const gate = new OperationGate(state, () => {});
  assert.equal(gate.tryAcquire('read').code, 'not-ready', 'starting');
  state.markServing();
  const unknown = gate.tryAcquire('read');
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 503);
  assert.equal(unknown.code, 'not-ready', 'serving, never probed');
  state.noteProbeStarted();
  state.recordProbeSuccess();
  assert.equal(gate.tryAcquire('read').ok, true);
  mono.t = 10_000;
  assert.equal(state.ready(), true, 'age exactly 10s still fresh');
  mono.t = 10_001;
  assert.equal(state.ready(), false, 'stale');
  assert.equal(gate.tryAcquire('read').status, 503);
  state.recordProbeSuccess();
  assert.equal(state.ready(), true);
  state.recordProbeFailure();
  assert.equal(state.ready(), false, 'failure invalidates until a later success');
  state.recordProbeSuccess();
  assert.equal(state.ready(), true);
  state.recordFatalMismatch();
  state.recordProbeSuccess();
  assert.equal(state.phase, 'failed');
  assert.equal(state.ready(), false);
});

test('probe custody: no overlap, 5s min interval, only while serving', async () => {
  const { mono, state, gate } = rig();
  const probe = gate.tryAcquireProbe();
  assert.ok(probe);
  assert.equal(gate.tryAcquireProbe(), undefined, 'no overlap');
  assert.equal(gate.active().probe, 1);
  assert.deepEqual({ s: gate.active().submit, r: gate.active().read }, { s: 0, r: 0 }, 'outside request counts');
  probe.settleWith(Promise.resolve());
  await tick();
  assert.equal(gate.active().probe, 0);
  assert.ok(gate.tryAcquireProbe());
  mono.t = 0;
  state.noteProbeStarted();
  mono.t = 4_999;
  assert.equal(state.probeDue(), false);
  mono.t = 5_000;
  assert.equal(state.probeDue(), true);
  state.markDraining();
  assert.equal(state.probeDue(), false);
  assert.equal(gate.tryAcquireProbe(), undefined, 'not serving');
});

test('abort scopes are distinct for concurrent operations', async () => {
  const { gate, scope, connection } = rig();
  const a = gate.tryAcquire('read').permit;
  const b = gate.tryAcquire('read').permit;
  const discA = new AbortController();
  const discB = new AbortController();
  const nativeA = deferred();
  const nativeB = deferred();
  const ra = scope(a, { disconnectSignal: discA.signal }).rpc(() => nativeA.promise);
  const rb = scope(b, { disconnectSignal: discB.signal }).rpc(() => nativeB.promise);
  assert.equal(connection.signals.length, 2);
  assert.notEqual(connection.signals[0], connection.signals[1]);
  discA.abort();
  await tick();
  assert.equal(connection.signals[0].aborted, true);
  assert.equal(connection.signals[1].aborted, false, 'other scope unaffected');
  nativeA.resolve('a');
  nativeB.resolve('b');
  const [resA, resB] = await Promise.all([ra, rb]);
  assert.equal(resA.ok, false);
  assert.equal(resA.reason, 'disconnected');
  assert.deepEqual(resB, { ok: true, value: 'b' });
});

test('read disconnect aborts the native call and classifies disconnected', async () => {
  const { acquire, scope, connection, gate } = rig();
  const permit = acquire('read');
  const disc = new AbortController();
  const native = deferred();
  const pending = scope(permit, { disconnectSignal: disc.signal }).rpc(() => native.promise);
  disc.abort();
  await tick();
  assert.equal(connection.signals[0].aborted, true);
  native.reject(new Error('cancelled'));
  const res = await pending;
  assert.equal(res.ok, false);
  assert.equal(res.kind, 'refused');
  assert.equal(res.reason, 'disconnected');
  assert.equal(res.dispatched, true);
  assert.equal(res.stuck, false);
  permit.settleWith(Promise.resolve());
  await tick();
  assert.equal(permit.released, true);
  assert.equal(gate.active().read, 0);
});

test('read disconnect before the call makes no native effect', async () => {
  const { acquire, scope, connection, timers } = rig();
  const permit = acquire('read');
  const disc = new AbortController();
  disc.abort();
  const s = scope(permit, { disconnectSignal: disc.signal });
  const res = await s.rpc(() => deferred().promise);
  assert.equal(res.reason, 'aborted-before-call');
  assert.equal(res.dispatched, false);
  assert.equal(connection.signals.length, 0);
  assert.equal(connection.deadlines.length, 0);
  assert.equal(timers.live().length, 1, 'only the operation timer');
});

test('submit disconnect after dispatch does not cancel and keeps permit until actual settlement', async () => {
  const { acquire, scope, connection, gate } = rig();
  const permit = acquire('submit');
  const disc = new AbortController();
  const native = deferred();
  let nativeCalls = 0;
  const s = scope(permit, { disconnectSignal: disc.signal });
  const dispatchRpc = s.rpc(
    () => {
      nativeCalls += 1;
      return native.promise;
    },
    { dispatches: true },
  );
  let settledChain = false;
  const chain = dispatchRpc.then((r) => {
    settledChain = true;
    return r;
  });
  permit.settleWith(chain);
  disc.abort();
  await tick();
  assert.equal(connection.signals[0].aborted, false, 'composed signal not aborted by disconnect');
  assert.equal(settledChain, false);
  assert.equal(permit.released, false);
  assert.equal(gate.active().submit, 1);
  // A later RPC in the same submit also ignores the disconnect, even before it is made.
  const second = await s.rpc(() => Promise.resolve('follow-up'));
  assert.deepEqual(second, { ok: true, value: 'follow-up' });
  assert.equal(permit.released, false, 'still held while dispatch promise is pending');
  native.resolve('done');
  const res = await chain;
  assert.deepEqual(res, { ok: true, value: 'done' });
  await tick();
  assert.equal(permit.released, true, 'actual settlement releases');
  assert.equal(gate.active().submit, 0);
  assert.equal(nativeCalls, 1, 'dispatch executed once; no retry and no cancel RPC');
});

test('submit before dispatch still observes disconnect', async () => {
  const { acquire, scope } = rig();
  const permit = acquire('submit');
  const disc = new AbortController();
  const native = deferred();
  const pending = scope(permit, { disconnectSignal: disc.signal }).rpc(() => native.promise);
  disc.abort();
  await tick();
  native.resolve('x');
  const res = await pending;
  assert.equal(res.reason, 'disconnected');
});

test('probe permits ignore a disconnect signal', async () => {
  const { gate, scope, connection } = rig();
  const probe = gate.tryAcquireProbe();
  const disc = new AbortController();
  const native = deferred();
  const pending = scope(probe, { disconnectSignal: disc.signal, operationBudgetMs: 5_000 }).rpc(() => native.promise);
  disc.abort();
  await tick();
  assert.equal(connection.signals[0].aborted, false);
  native.resolve('ok');
  assert.deepEqual(await pending, { ok: true, value: 'ok' });
});

test('operation deadline elapsed before an RPC means zero native calls and zero new timers', async () => {
  for (const mono of [12_000, 13_000]) {
    const r = rig();
    const permit = r.acquire('read');
    const s = r.scope(permit);
    const timersBefore = r.timers.all.length;
    r.mono.t = mono;
    let fnCalls = 0;
    const res = await s.rpc(() => {
      fnCalls += 1;
      return Promise.resolve();
    });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'budget-exhausted');
    assert.equal(res.dispatched, false);
    assert.equal(fnCalls, 0);
    assert.equal(r.connection.signals.length, 0);
    assert.equal(r.connection.deadlines.length, 0, `mono ${mono}`);
    assert.equal(r.timers.all.length, timersBefore, 'no new timers');
  }
});

test('operation timer expiry before an RPC refuses without a native call', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const s = r.scope(permit);
  r.timers.fireMs(12_000);
  const res = await s.rpc(() => Promise.resolve());
  assert.equal(res.reason, 'aborted-before-call');
  assert.equal(r.connection.deadlines.length, 0);
});

test('native withDeadline and local timer share one remaining-budget value', async () => {
  const cases = [
    { mono: 3_000, expected: 5_000 }, // remaining 9000, capped
    { mono: 10_200, expected: 1_800 }, // remaining 1800
  ];
  for (const { mono, expected } of cases) {
    const r = rig();
    const permit = r.acquire('read');
    const s = r.scope(permit);
    assert.equal(s.deadlineAt, 12_000);
    r.mono.t = mono;
    const wallAtCall = r.wall.t;
    const native = deferred();
    const pending = s.rpc(() => native.promise);
    assert.deepEqual(r.connection.deadlines, [wallAtCall + expected]);
    const rpcTimers = r.timers.all.filter((t) => t.ms !== 12_000);
    assert.deepEqual(
      rpcTimers.map((t) => t.ms),
      [expected],
    );
    native.resolve(1);
    assert.deepEqual(await pending, { ok: true, value: 1 });
    assert.equal(rpcTimers[0].cleared, true, 'local timer cleared on completion');
  }
});

test('wall clock movement between RPCs changes the native deadline, never the monotonic deadline', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const s = r.scope(permit);
  const w0 = r.wall.t;
  r.mono.t = 3_000;
  await s.rpc(() => Promise.resolve(1));
  r.wall.t = w0 - 3_600_000; // wall jumps back an hour
  await s.rpc(() => Promise.resolve(2));
  r.wall.t = w0 + 86_400_000; // and forward a day
  await s.rpc(() => Promise.resolve(3));
  assert.equal(s.deadlineAt, 12_000);
  assert.deepEqual(r.connection.deadlines, [w0 + 5_000, w0 - 3_600_000 + 5_000, w0 + 86_400_000 + 5_000]);
  r.mono.t = 12_000;
  const refused = await s.rpc(() => Promise.resolve(4));
  assert.equal(refused.reason, 'budget-exhausted', 'only monotonic time exhausts the budget');
  assert.equal(r.connection.deadlines.length, 3);
});

test('rpc timeout with late completion inside grace: classified, not stuck, release after settlement', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const s = r.scope(permit);
  const native = deferred();
  const pending = s.rpc(() => native.promise);
  permit.settleWith(pending);
  r.timers.fireMs(5_000);
  await tick();
  assert.equal(r.connection.signals[0].aborted, true);
  native.resolve('late');
  const res = await pending;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'rpc-timeout');
  assert.equal(res.dispatched, true);
  assert.equal(res.stuck, false);
  assert.equal(r.shutdowns.length, 0);
  assert.equal(r.state.phase, 'serving');
  await tick();
  assert.equal(permit.released, true);
});

test('never-settling native promise retains the permit and fails the process once', async () => {
  const r = rig();
  const permit = r.acquire('submit');
  const s = r.scope(permit);
  const native = deferred();
  const pending = s.rpc(() => native.promise, { dispatches: true });
  permit.settleWith(pending);
  r.timers.fireMs(5_000);
  await tick();
  r.timers.fireMs(1_000); // abort grace
  const res = await pending;
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'rpc-timeout');
  assert.equal(res.dispatched, true);
  assert.equal(res.stuck, true);
  assert.equal(r.state.phase, 'failed');
  assert.equal(r.state.ready(), false);
  assert.equal(r.state.live(), false);
  assert.equal(r.shutdowns.length, 1);
  permit.reportStuck();
  assert.equal(r.shutdowns.length, 1, 'shutdown callback exactly once');
  await tick();
  assert.equal(permit.released, false);
  assert.equal(r.gate.active().submit, 1);
  let idle = false;
  r.gate.whenIdle().then(() => {
    idle = true;
  });
  await tick();
  assert.equal(idle, false);
  assert.equal(r.gate.tryAcquire('read').code, 'not-ready', 'admission stopped');
  native.resolve('finally');
  await tick();
  assert.equal(permit.released, true, 'only actual settlement releases');
  assert.equal(idle, true);
  assert.equal(r.shutdowns.length, 1);
});

test('operation deadline abort is classified operation-deadline', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const s = r.scope(permit);
  const native = deferred();
  const pending = s.rpc(() => native.promise);
  r.timers.fireMs(12_000);
  await tick();
  native.resolve(1);
  const res = await pending;
  assert.equal(res.reason, 'operation-deadline');
});

test('shutdown signal aborts with the shutdown reason', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const shutdown = new AbortController();
  const native = deferred();
  const pending = r.scope(permit, { shutdownSignal: shutdown.signal }).rpc(() => native.promise);
  shutdown.abort();
  await tick();
  native.resolve(1);
  assert.equal((await pending).reason, 'shutdown');
});

test('no unhandled rejection from late native rejection, sync throw or native error', async () => {
  const seen = [];
  const onUnhandled = (reason) => seen.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const r = rig();
    // Late rejection after abort and grace expiry.
    const p1 = r.acquire('read');
    const s1 = r.scope(p1);
    const late = deferred();
    const pending = s1.rpc(() => late.promise);
    p1.settleWith(pending);
    r.timers.fireMs(5_000);
    await tick();
    r.timers.fireMs(1_000);
    assert.equal((await pending).stuck, true);
    late.reject(new Error('late failure'));
    await tick();
    await tick();
    assert.equal(p1.released, true);

    // Native error without abort is returned, not thrown (fresh rig: the first gate failed itself).
    const r2 = rig();
    const p2 = r2.acquire('read');
    const boom = new Error('native boom');
    const res2 = await r2.scope(p2).rpc(() => Promise.reject(boom));
    assert.equal(res2.ok, false);
    assert.equal(res2.kind, 'native-error');
    assert.equal(res2.error, boom);

    // Synchronous throw from the connection wrapper becomes a native error.
    const p3 = r2.acquire('read');
    const throwing = { ...r2.connection, withAbortSignal: () => { throw new Error('sync'); } };
    const res3 = await createRpcScope({
      permit: p3,
      connection: throwing,
      monotonicNow: () => r2.mono.t,
      wallNow: () => r2.wall.t,
      timers: r2.timers,
    }).rpc(() => Promise.resolve());
    assert.equal(res3.kind, 'native-error');
    await tick();
    await tick();
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.deepEqual(seen, []);
});

test('dispose clears the operation timer and refuses later calls without native effect', async () => {
  const r = rig();
  const permit = r.acquire('read');
  const s = r.scope(permit);
  s.dispose();
  assert.equal(r.timers.live().length, 0);
  const res = await s.rpc(() => Promise.resolve());
  assert.equal(res.reason, 'budget-exhausted');
  assert.equal(r.connection.deadlines.length, 0);
});

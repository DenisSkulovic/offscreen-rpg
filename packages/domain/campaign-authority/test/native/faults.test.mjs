// D04-E1-16.T03 offline unit proof: fake client, fake IPC, fake Pool only. No socket, no database, no native claim.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import {
  FaultError, POINT_TABLE, SIGS, UNMAPPED_POINTS, createSequenceGuard, installFaultController, installPoolInterception,
  matchPoint, parseQueryArgs, validateChildFrame, validateParentFrame, validateSpec,
} from './faults.mjs';
import { runControlledAction, spawnControlledChild } from './child.mjs';

const NONCE = 'nonce-1';
const REG = { host: 'h', purpose: 'p', subject: 's', generation: 1, childId: 'c1' };
const OWNER = 'fixture-a-00000000-0000-4000-8000-000000000001';
const OP = '00000000-0000-4000-8000-0000000000aa';

class FakeClient {
  constructor() { this.calls = []; this.releases = []; this.marker = 'm'; }
  async query(...args) {
    this.calls.push(args);
    const text = typeof args[0] === 'string' ? args[0] : args[0].text;
    if (text === 'SELECT pg_backend_pid()') return { rows: [{ pg_backend_pid: 4242 }], command: 'SELECT', rowCount: 1 };
    if (text.startsWith('BEGIN')) return { command: 'BEGIN', rowCount: null };
    if (text === 'COMMIT' || text === 'ROLLBACK') return { command: text, rowCount: null };
    if (text.includes('for update')) return { command: 'SELECT', rowCount: 1 };
    return { command: 'UPDATE', rowCount: 1 };
  }
  release(arg) { this.releases.push(arg); }
}
class FakePool { async connect() { const c = new FakeClient(); FakePool.last = c; return c; } }

function rig(specOver = {}) {
  const sent = [];
  const ctrl = installFaultController({ send: (f) => sent.push(f), registration: REG, expectedTarget: { nonce: NONCE } });
  const spec = { actionId: 'a1', scenarioId: 's1', childId: 'c1', action: 'act', txRole: 'start', point: 'start', occurrence: 1, mode: 'pause-after', scope: { nonce: NONCE, operationId: OP }, ...specOver };
  return { sent, ctrl, spec };
}
const START_ARGS = () => [{ text: SIGS.start.text, rowMode: 'array', types: { getTypeParser() {} } }, ['i', 'c', 's', OP]];
const rows = (n) => n;

async function withClient(ctrl, fn) {
  const orig = FakePool.prototype.connect;
  const h = installPoolInterception({ controller: ctrl, Pool: FakePool });
  const pool = new FakePool();
  h.registerPool(pool);
  const c = await pool.connect();
  try { return await fn(c, h); } finally { if (h.openClients() > 0) c.release(); h.restore(); assert.equal(FakePool.prototype.connect, orig); }
}
const tick = () => new Promise((r) => setImmediate(r));

test('matcher accepts exact signature, both shapes, preserved args', () => {
  const a = parseQueryArgs(START_ARGS());
  assert.equal(matchPoint('start', a, { operationId: OP }), true);
  assert.equal(matchPoint('start', parseQueryArgs([SIGS.start.text, ['i', 'c', 's', OP]]), { operationId: OP }), true);
  assert.equal(matchPoint('start', parseQueryArgs([{ text: SIGS.start.text, values: ['i', 'c', 's', OP] }]), { operationId: OP }), true);
});
test('matcher rejects wrong scope, count, text, shape', () => {
  const a = parseQueryArgs(START_ARGS());
  assert.equal(matchPoint('start', a, { operationId: 'other' }), false);
  assert.equal(matchPoint('start', { text: a.text, values: a.values.slice(1) }, { operationId: OP }), false);
  assert.equal(matchPoint('start', { text: a.text + ' ', values: a.values }, { operationId: OP }), false);
  assert.equal(matchPoint('bind', a, { operationId: OP }), false);
  for (const bad of [[SIGS.start.text, ['x'], () => {}], [{ text: 't', name: 'n' }], [{ text: 't', rowMode: 'object' }], [{ text: 't', foo: 1 }],
    [{ text: 't', values: [1] }, [2]], [{ submit() {} }], [], [1], [{ text: 't' }, 'x']]) assert.throws(() => parseQueryArgs(bad), (e) => e.code === 'bad-shape');
  assert.doesNotThrow(() => parseQueryArgs([{ text: 't', values: [1] }, [1]]));
});
test('wrong txRole does not match; spec validation vs point kind', async () => {
  const { ctrl, spec, sent } = rig();
  ctrl.arm(spec);
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('dispatch'); // not the selected role
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await c.query(...START_ARGS());
    await c.query('COMMIT');
  });
  assert.throws(() => ctrl.finish('a1'), (e) => e.code === 'finish-mismatch' && /matched 0/.test(e.message));
  assert.equal(sent.filter((f) => f.type === 'hit').length, 0);
  assert.throws(() => validateSpec({ ...spec, mode: 'commit-before-forward' }), (e) => e.code === 'bad-mode');
  assert.throws(() => validateSpec({ ...spec, txRole: 'dispatch' }), (e) => e.code === 'bad-role');
  assert.throws(() => validateSpec({ ...spec, point: 'nope' }), (e) => e.code === 'bad-spec');
  assert.throws(() => validateSpec({ ...spec, occurrence: 0 }), (e) => e.code === 'bad-spec');
  assert.throws(() => validateSpec({ ...spec, extra: 1 }), (e) => e.code === 'bad-frame');
  assert.throws(() => validateSpec({ ...spec, scope: { nonce: NONCE } }), (e) => e.code === 'bad-scope');
  assert.throws(() => validateSpec({ ...spec, scope: { ...spec.scope, sql: 'x' } }), (e) => e.code === 'bad-scope');
});
test('occurrence selects the nth physical match only', async () => {
  const { ctrl, spec, sent } = rig({ occurrence: 2 });
  ctrl.arm(spec);
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await c.query(...START_ARGS());
    assert.equal(sent.filter((f) => f.type === 'hit').length, 0);
    const p = c.query(...START_ARGS());
    await tick();
    const hit = sent.find((f) => f.type === 'hit');
    assert.equal(hit.occurrence, 2);
    ctrl.release(hit.barrierId);
    await p;
    await c.query('COMMIT');
    c.release();
  });
  ctrl.finish('a1');
});
test('pause-before-and-after barrier ordering: no forward before release', async () => {
  const { ctrl, spec, sent } = rig({ point: 'owner-lock', txRole: 'start', mode: 'pause-before-and-after', scope: { nonce: NONCE, ownerId: OWNER } });
  ctrl.arm(spec);
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const before = c.calls.length;
    const p = c.query({ text: SIGS['owner-lock'].text, rowMode: 'array' }, [OWNER]);
    await tick();
    const h1 = sent.find((f) => f.type === 'hit' && f.stage === 'before');
    assert.equal(h1.forwardCount, 0);
    assert.equal(h1.backendPid, 4242);
    assert.equal(c.calls.length, before, 'statement must not be forwarded before release');
    ctrl.release(h1.barrierId);
    await tick();
    const h2 = sent.find((f) => f.type === 'hit' && f.stage === 'after');
    assert.equal(h2.forwardCount, 1);
    assert.equal(h2.rowCount, 1);
    assert.throws(() => ctrl.release(h1.barrierId), (e) => e.code === 'duplicate-release');
    assert.throws(() => ctrl.release('bogus'), (e) => e.code === 'unmatched-release');
    ctrl.release(h2.barrierId);
    assert.equal((await p).rowCount, 1);
    await c.query('COMMIT'); c.release();
  });
  ctrl.finish('a1');
  assert.deepEqual(sent.map((f) => f.seq), sent.map((_, i) => i + 1));
});
test('rollback-after throws private Error after awaited write; ROLLBACK ack required', async () => {
  const { ctrl, spec } = rig({ mode: 'rollback-after' });
  ctrl.arm(spec);
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await assert.rejects(c.query(...START_ARGS()), (e) => !(e instanceof FaultError) && e.code === undefined);
    assert.ok(c.calls.some((a) => a[0].text === SIGS.start.text), 'write was forwarded and awaited');
    await c.query('ROLLBACK'); c.release();
  });
  ctrl.finish('a1');
  const r2 = rig({ mode: 'rollback-after' });
  r2.ctrl.arm(r2.spec);
  await withClient(r2.ctrl, async (c) => {
    r2.ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await assert.rejects(c.query(...START_ARGS()));
    c.release();
  });
  assert.throws(() => r2.ctrl.finish('a1'), (e) => /rollback not acknowledged/.test(e.message));
});
async function commitRun(mode, afterFaultCommit = false) {
  const { ctrl, spec, sent } = rig({ point: 'commit', mode, scope: { nonce: NONCE } });
  ctrl.arm(spec);
  let client;
  await withClient(ctrl, async (c) => {
    client = c;
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await c.query(...START_ARGS());
    await assert.rejects(c.query('COMMIT'), (e) => !(e instanceof FaultError) && /connection terminated/.test(e.message));
    if (afterFaultCommit) await c.query('COMMIT');
    c.release(true);
  });
  return { ctrl, client, sent };
}
test('commit-before-forward: zero forwards; commit-after-forward: one real COMMIT forwarded', async () => {
  const b = await commitRun('commit-before-forward');
  assert.equal(b.client.calls.filter((a) => a[0] === 'COMMIT').length, 0);
  assert.equal(b.ctrl.finish('a1').forwarded, 0);
  assert.deepEqual(b.client.releases, [true]);
  const a = await commitRun('commit-after-forward');
  assert.equal(a.client.calls.filter((x) => x[0] === 'COMMIT').length, 1);
  assert.equal(a.ctrl.finish('a1').forwarded, 1);
});
test('fake ACK after ambiguity and missing discard fail finish', async () => {
  const x = await commitRun('commit-after-forward', true);
  assert.throws(() => x.ctrl.finish('a1'), (e) => /acknowledged after ambiguity/.test(e.message));
  const { ctrl, spec } = rig({ point: 'commit', mode: 'commit-before-forward', scope: { nonce: NONCE } });
  ctrl.arm(spec);
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await assert.rejects(c.query('COMMIT'));
    c.release(); // not discarded
  });
  assert.throws(() => ctrl.finish('a1'), (e) => /release\(true\)/.test(e.message));
});
test('missing hit, unclassified write and duplicate arm / cross-child / wrong target fail', async () => {
  const { ctrl, spec } = rig();
  ctrl.arm(spec);
  assert.throws(() => ctrl.arm({ ...spec, actionId: 'a2' }), (e) => e.code === 'already-armed');
  await withClient(ctrl, async (c) => {
    ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]);
    await c.query('UPDATE "mystery" SET x = $1', [1]); // never classified
    c.release();
  });
  assert.throws(() => ctrl.finish('a1'), (e) => /unclassified write/.test(e.message) && /matched 0/.test(e.message));
  const r = rig();
  assert.throws(() => r.ctrl.arm({ ...r.spec, childId: 'other' }), (e) => e.code === 'cross-child');
  assert.throws(() => r.ctrl.arm({ ...r.spec, scope: { ...r.spec.scope, nonce: 'nope' } }), (e) => e.code === 'wrong-target');
  assert.throws(() => r.ctrl.finish('zzz'), (e) => e.code === 'crossed-frame');
});
test('frames: closed validators, unknown/duplicate/stale/crossed refused', () => {
  const { spec } = rig();
  assert.doesNotThrow(() => validateParentFrame({ type: 'arm', actionId: 'a1', seq: 1, spec }));
  assert.throws(() => validateParentFrame({ type: 'arm', actionId: 'zz', seq: 1, spec }), (e) => e.code === 'crossed-frame');
  assert.throws(() => validateParentFrame({ type: 'eval', actionId: 'a1', seq: 1, code: 'x' }), (e) => e.code === 'unknown-frame');
  assert.throws(() => validateParentFrame({ type: 'release', actionId: 'a1', seq: 1, barrierId: 'b', extra: 1 }), (e) => e.code === 'bad-frame');
  assert.throws(() => validateChildFrame({ type: 'release', actionId: 'a1', seq: 1, barrierId: 'b' }), (e) => e.code === 'unknown-frame');
  assert.throws(() => validateChildFrame({ type: 'armed', actionId: 'a1', seq: 0 }), (e) => e.code === 'bad-frame');
  const g = createSequenceGuard();
  g.accept({ actionId: 'a1', seq: 1 });
  assert.throws(() => g.accept({ actionId: 'a1', seq: 1 }), (e) => e.code === 'stale-frame');
  assert.throws(() => g.accept({ actionId: 'a1', seq: 3 }), (e) => e.code === 'skipped-frame');
});
test('interception: symmetric install/restore, callback overload and unregistered pool refused, double release refused', async () => {
  const orig = FakePool.prototype.connect;
  const { ctrl } = rig();
  const h = installPoolInterception({ controller: ctrl, Pool: FakePool });
  assert.notEqual(FakePool.prototype.connect, orig);
  await assert.rejects(new FakePool().connect(), (e) => e.code === 'unregistered-pool');
  const pool = new FakePool(); h.registerPool(pool);
  await assert.rejects(pool.connect(() => {}), (e) => e.code === 'bad-connect');
  const c = await pool.connect();
  await assert.rejects(pool.connect(), (e) => e.code === 'too-many-clients');
  assert.throws(() => h.restore(), (e) => e.code === 'clients-open');
  c.release();
  assert.throws(() => c.release(), (e) => e.code === 'double-release');
  h.restore();
  assert.equal(FakePool.prototype.connect, orig);
  assert.throws(() => h.restore(), (e) => e.code === 'already-restored');
});
test('POINT_TABLE completeness vs section 6.3 inventory', () => {
  const inventory = ['reserve-budget', 'reserve-operation', 'prep-genesis-revision', 'prep-opening', 'admit-campaign', 'admit-association', 'admit-root', 'admit-stage', 'admit-active', 'admit-notice',
    'decision-budget', 'decision-operation', 'decision-stage', 'decision-active', 'decision-notice', 'start', 'bind', 'mark-event', 'mark-custody', 'mark-operation', 'mark-view', 'permission-epoch', 'mount-epoch',
    'invocation', 'dispatch', 'settlement', 'undispatched', 'complete-custody', 'complete-event', 'complete-operation', 'complete-view', 'publication-prepare', 'permit-reserve', 'permit-retire', 'permit-consume',
    'adopt-revision', 'adopt-root', 'adopt-receipt', 'adopt-stage', 'publish-scene', 'publish-operation', 'publish-head',
    'owner-lock', 'mount-lock', 'commit', 'initial-selector-commit', 'final-clock'];
  const unmapped = new Set(UNMAPPED_POINTS.map((u) => u.id));
  for (const id of inventory) {
    const mapped = Object.hasOwn(POINT_TABLE, id);
    assert.ok(mapped !== unmapped.has(id), `${id} must be exactly one of mapped/unmapped`);
    if (mapped && POINT_TABLE[id].sig !== null) assert.ok(SIGS[POINT_TABLE[id].sig].text.length > 0);
    if (!mapped) assert.ok(UNMAPPED_POINTS.find((u) => u.id === id).reason.length > 10);
  }
  for (const id of [...Object.keys(POINT_TABLE), ...unmapped]) assert.ok(inventory.includes(id), `${id} not in 6.3`);
});
test('child.runControlledAction drives arm/release over a fake channel; spawn stores handle', async () => {
  const handlers = []; const out = [];
  const channel = { send: (f) => out.push(f), on: (h) => handlers.push(h), off: () => {} };
  const FP = class extends FakePool {};
  const run = runControlledAction({
    registration: REG, expectedTarget: { nonce: NONCE }, channel, Pool: FP,
    actions: { act: async (ctx) => { const p = new FP(); ctx.registerPool(p); const c = await p.connect(); ctx.controller.declareRole('start'); await c.query('BEGIN ISOLATION LEVEL READ COMMITTED'); await c.query(SIGS['owner-lock'].text, [OWNER]); await c.query(...START_ARGS()); await c.query('COMMIT'); c.release(); return { ok: true }; } },
  });
  const { spec } = rig();
  handlers[0]({ type: 'arm', actionId: 'a1', seq: 1, spec });
  await tick(); await tick();
  const hit = out.find((f) => f.type === 'hit');
  handlers[0]({ type: 'release', actionId: 'a1', seq: 2, barrierId: hit.barrierId });
  const res = await run;
  assert.equal(res.finished.matched, 1);
  assert.equal(out.at(-1).type, 'finished');
  // spawn: fake fork returns the handle we can inspect; parent frames get monotonic seq
  const listeners = {}; const sentToChild = [];
  const handle = { on: (e, f) => { listeners[e] = f; }, once: (e, f) => { listeners[`once:${e}`] = f; }, send: (f) => sentToChild.push(f), kill() {} };
  const sp = spawnControlledChild({ fork: () => handle, modulePath: 'x', timers: { set: () => 1, clear() {} } });
  assert.equal(sp.child, handle);
  sp.send({ type: 'arm', actionId: 'a1', spec });
  sp.send({ type: 'release', actionId: 'a1', barrierId: 'b' });
  assert.deepEqual(sentToChild.map((f) => f.seq), [1, 2]);
  listeners.message({ type: 'armed', actionId: 'a1', seq: 1 });
  listeners['once:exit'](0, null);
  const exit = await sp.waitExit();
  assert.equal(exit.reaped, true); assert.equal(exit.violation, null);
});
test('real pg resolvability only (no connection)', (t) => {
  let Pool;
  try { Pool = createRequire(createRequire(import.meta.url).resolve('@offscreen/db')); } catch (e) { t.skip(`@offscreen/db not resolvable: ${e.code}`); return; }
  try { assert.equal(typeof Pool('pg').Pool.prototype.connect, 'function'); } catch (e) { t.skip(`pg not resolvable: ${e.code}`); }
});

/* ---- T03 completion: every mapped write point matches each variant's exact text and rejects perturbations ---- */
const scopeFor = (p) => Object.fromEntries(p.scope.map((k) => [k, `S-${k}`]));
const valuesFor = (sig, p) => sig.params.map((n, i) => (p.scope.includes(n) ? `S-${n}` : `v${i}`));
test('every mapped write point: each variant matches exactly and rejects perturbed text / count / scope value', () => {
  let variants = 0;
  for (const p of Object.values(POINT_TABLE)) {
    if (p.sig === null || p.kind !== 'write') continue;
    const names = p.sigs ?? [p.sig];
    for (const name of names) {
      const sig = SIGS[name]; variants += 1;
      const parsed = { text: sig.text, values: valuesFor(sig, p) };
      assert.equal(matchPoint(p.id, parsed, scopeFor(p)), true, `${p.id}/${name}`);
      assert.equal(matchPoint(p.id, { text: sig.text + ' ', values: parsed.values }, scopeFor(p)), false, `${p.id}/${name} text`);
      assert.equal(matchPoint(p.id, { text: sig.text, values: [...parsed.values, 'x'] }, scopeFor(p)), false, `${p.id}/${name} count`);
      assert.equal(matchPoint(p.id, { text: sig.text, values: parsed.values.slice(1) }, scopeFor(p)), false, `${p.id}/${name} short`);
      for (const k of p.scope) assert.equal(matchPoint(p.id, parsed, { ...scopeFor(p), [k]: 'other' }), false, `${p.id}/${name} scope ${k}`);
    }
  }
  assert.equal(variants, Object.values(POINT_TABLE).filter((p) => p.sig !== null && p.kind === 'write').reduce((n, p) => n + (p.sigs ?? [p.sig]).length, 0));
  assert.ok(variants >= 50, `variants ${variants}`);
});
test('closed variant tables: revision N=1..4 (12N params), permit 2x2 per op, aliases share one physical text, no variant crosses points', () => {
  for (let n = 1; n <= 4; n += 1) assert.equal(SIGS[`rev-${n}`].params.length, 12 * n);
  assert.equal(matchPoint('prep-genesis-revision', { text: SIGS['rev-5']?.text ?? 'x', values: [] }, { libraryId: 'L' }), false);
  for (const op of ['reserve', 'consume', 'retire']) assert.equal(POINT_TABLE[`permit-${op}`].sigs.length, 4);
  assert.equal(POINT_TABLE['mark-event'].sig, POINT_TABLE['complete-event'].sig);
  assert.equal(POINT_TABLE['mark-view'].sig, POINT_TABLE['complete-view'].sig);
  assert.equal(POINT_TABLE['admit-notice'].sig, POINT_TABLE['decision-notice'].sig);
  assert.ok(POINT_TABLE['mark-operation'].sigs.includes('mark-operation') && POINT_TABLE['mark-operation'].sigs.includes('cas-mark'));
  assert.notEqual(SIGS['cas-mark'].text, SIGS['cas-result'].text);
  assert.notEqual(SIGS['permit-consume-opening-admit-1'].text, SIGS['permit-consume-publication-1'].text);
  assert.deepEqual(UNMAPPED_POINTS.map((u) => u.id), ['mount-epoch']);
});
test('role cross-check: observed sequence must start with owner lock and statements must belong to the declared role', async () => {
  const a = rig(); a.ctrl.arm(a.spec);
  await withClient(a.ctrl, async (c) => {
    a.ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await c.query(SIGS.bind.text, SIGS.bind.params.map((_, i) => `v${i}`)); // no owner lock first; not the armed point
    await c.query('COMMIT');
    c.release();
  });
  assert.throws(() => a.ctrl.finish('a1'), (e) => /role-sequence-mismatch/.test(e.message));
  const b = rig({ point: 'owner-lock', mode: 'pause-after', scope: { nonce: NONCE, ownerId: OWNER } }); b.ctrl.arm(b.spec);
  await withClient(b.ctrl, async (c) => {
    b.ctrl.declareRole('start');
    await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const p = c.query(SIGS['owner-lock'].text, [OWNER]);
    for (let i = 0; i < 50 && !b.sent.some((f) => f.type === 'hit'); i += 1) await tick();
    const hit = b.sent.find((f) => f.type === 'hit');
    assert.ok(hit, 'owner-lock hit expected'); // fail fast, never wait on an unreleased barrier
    b.ctrl.release(hit.barrierId); await p;
    await c.query(SIGS.dispatch.text, SIGS.dispatch.params.map((_, i) => `v${i}`)); // dispatch statement under declared role start
    await c.query('COMMIT'); c.release();
  });
  assert.throws(() => b.ctrl.finish('a1'), (e) => /role-mismatch/.test(e.message));
});

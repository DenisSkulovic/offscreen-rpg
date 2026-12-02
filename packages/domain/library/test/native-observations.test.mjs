import assert from 'node:assert/strict';
import test from 'node:test';
import { createOriginLedger } from '../test-dist/fixtures/native-observations.js';
import { composeFixture, runFixtureInvocation } from '../test-dist/fixtures/composition.js';

const S1 = '00000000-0000-4000-8000-000000000001';
const S2 = '00000000-0000-4000-8000-000000000002';
const ev = (sequence, event, method = 'GET', scopeId = S1) => ({ scopeId, sequence, event, method });
const fresh = () => { const l = createOriginLedger({ scopeIds: [S1, S2] }); return { l, r: l.register() }; };
const Z = { get: 0, head: 0, put: 0, other: 0 };

test('scopes zero-initialized; snapshot valid with no events', () => {
  const { l } = fresh();
  const s = l.snapshot();
  assert.equal(s.valid, true);
  assert.deepEqual(s.scopes, { [S1]: Z, [S2]: Z });
});

test('exactly once on send-start; repeated settled/terminal add no sends; method split', () => {
  const { l, r } = fresh();
  r.observe(ev(1, 'send-start'));
  for (let i = 0; i < 3; i += 1) { r.observe(ev(1, 'send-settled')); r.observe(ev(1, 'body-terminal')); }
  r.observe(ev(2, 'send-start', 'HEAD'));
  r.observe(ev(3, 'send-start', 'PUT'));
  r.observe(ev(4, 'send-start', 'other'));
  r.observe(ev(5, 'send-start', 'GET', S2));
  const s = l.snapshot();
  assert.equal(s.valid, true);
  assert.deepEqual(s.scopes[S1], { get: 1, head: 1, put: 1, other: 1 });
  assert.deepEqual(s.scopes[S2], { get: 1, head: 0, put: 0, other: 0 });
});

test('snapshots are detached', () => {
  const { l, r } = fresh();
  r.observe(ev(1, 'send-start'));
  const a = l.snapshot();
  try { a.scopes[S1].get = 99; } catch { /* frozen is fine */ }
  a.scopes[S1] = { get: 99, head: 0, put: 0, other: 0 };
  a.compositions['comp-1'].scopes[S1] = Z;
  assert.equal(l.snapshot().scopes[S1].get, 1);
  assert.equal(l.snapshot().compositions['comp-1'].scopes[S1].get, 1);
});

test('two compositions are independent; totals sum; ids unique', () => {
  const l = createOriginLedger({ scopeIds: [S1] });
  const a = l.register(); const b = l.register();
  assert.notEqual(a.compositionId, b.compositionId);
  a.observe(ev(1, 'send-start')); b.observe(ev(1, 'send-start')); b.observe(ev(2, 'send-start', 'PUT'));
  const s = l.snapshot();
  assert.equal(s.valid, true);
  assert.equal(s.compositions[a.compositionId].scopes[S1].get, 1);
  assert.deepEqual(s.compositions[b.compositionId].scopes[S1], { get: 1, head: 0, put: 1, other: 0 });
  assert.deepEqual(s.scopes[S1], { get: 2, head: 0, put: 1, other: 0 });
});

const invalidates = (name, reason, run) => test(`invalidates: ${name}`, async () => {
  const { l, r } = fresh();
  await run(r, l);
  const s = l.snapshot();
  assert.equal(s.valid, false);
  assert.ok(s.reasons.includes(reason), JSON.stringify(s.reasons));
});
invalidates('duplicate start', 'duplicate-start', (r) => { r.observe(ev(1, 'send-start')); r.observe(ev(1, 'send-start')); });
invalidates('settled before start', 'impossible-order', (r) => { r.observe(ev(1, 'send-settled')); });
invalidates('terminal before start', 'impossible-order', (r) => { r.observe(ev(1, 'body-terminal')); });
invalidates('terminal before settled', 'impossible-order', (r) => { r.observe(ev(1, 'send-start')); r.observe(ev(1, 'body-terminal')); });
invalidates('unexpected scope', 'unexpected-scope', (r) => { r.observe(ev(1, 'send-start', 'GET', '00000000-0000-4000-8000-0000000000ff')); });
invalidates('malformed event', 'malformed-event', (r) => { r.observe({ scopeId: S1, sequence: 0, event: 'send-start', method: 'GET' }); });
invalidates('method mismatch', 'method-mismatch', (r) => { r.observe(ev(1, 'send-start')); r.observe(ev(1, 'send-settled', 'PUT')); });
invalidates('throwing delegate', 'observer-exception', (r, l) => {
  const composed = composeFixture({
    actor: 'actor-a', database: { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: (_p, run) => run({}) },
    namespaces: [], executor: { executorId: 'x', deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] },
    observeOrigin: () => { throw new Error('boom'); },
  });
  l.retain(r.compositionId, composed);
  composed.observeOrigin(ev(1, 'send-start'));
});

const mkDb = () => ({ db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: (_p, run) => run({}) });
const exec = { executorId: 'x', deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] };

test('invalidates: origin event while a transaction is active (real composeFixture seam)', async () => {
  const l = createOriginLedger({ scopeIds: [S1] });
  const r = l.register();
  const composed = composeFixture({ actor: 'actor-a', database: mkDb(), namespaces: [], executor: exec, observeOrigin: r.observe });
  l.retain(r.compositionId, composed);
  await composed.database.transaction({ name: 'p' }, async () => { composed.observeOrigin(ev(1, 'send-start')); });
  const s = l.snapshot();
  assert.equal(s.valid, false);
  assert.deepEqual(s.reasons, ['origin-under-transaction']);
  assert.equal(s.compositions[r.compositionId].valid, false);
});

test('scenario tag observed where available; untagged events add no scenario entry', async () => {
  const l = createOriginLedger({ scopeIds: [S1] });
  const r = l.register();
  r.observe(ev(1, 'send-start'));
  await runFixtureInvocation('scn-a', async () => { r.observe(ev(2, 'send-start', 'PUT')); });
  const s = l.snapshot();
  assert.deepEqual(Object.keys(s.scenarios), ['scn-a']);
  assert.deepEqual(s.scenarios['scn-a'][S1], { get: 0, head: 0, put: 1, other: 0 });
  assert.equal(s.scopes[S1].get + s.scopes[S1].put, 2);
});

test('body-terminal comparison: success, missing terminal, failed GET without terminal, origin sequence cutoff, non-GET, unknown', () => {
  const { l, r } = fresh();
  const id = r.compositionId;
  const x = (o) => l.compareBodyTerminal({ compositionId: id, scopeId: S1, sequence: 1, requireTerminal: true, originSequenceCutoff: 1, ...o });
  assert.equal(x({}).reason, 'selected-get-not-started');
  r.observe(ev(1, 'send-start'));
  assert.equal(x({}).reason, 'selected-get-not-settled');
  r.observe(ev(1, 'send-settled'));
  assert.equal(x({}).reason, 'selected-get-body-not-terminal');
  // failed GET: settled with an error, no response body terminal; terminal not required
  assert.deepEqual(x({ requireTerminal: false }), { ok: true, reason: 'ok' });
  r.observe(ev(1, 'body-terminal'));
  assert.deepEqual(x({}), { ok: true, reason: 'ok' });
  r.observe(ev(2, 'send-start', 'PUT'));
  assert.equal(x({}).reason, 'origin-sequence-cutoff-exceeded');
  assert.equal(x({ originSequenceCutoff: 2 }).ok, true);
  assert.equal(x({ sequence: 2, originSequenceCutoff: 2, requireTerminal: false }).reason, 'selected-call-not-get');
  assert.equal(l.compareBodyTerminal({ compositionId: 'nope', scopeId: S1, sequence: 1, requireTerminal: false, originSequenceCutoff: 9 }).reason, 'unknown-composition');
  r.observe(ev(1, 'send-start'));
  assert.match(x({ originSequenceCutoff: 2 }).reason, /^invalid-evidence:duplicate-start/);
});

test('retained compositions listed in registration order; snapshot holds no credential/body content', () => {
  const l = createOriginLedger({ scopeIds: [S1] });
  const a = l.register(); const b = l.register();
  l.retain(a.compositionId, { tag: 'A', secret: 'AKIA-SECRET', body: 'payload-bytes' });
  l.retain(b.compositionId, { tag: 'B' });
  assert.deepEqual(l.retained().map((c) => c.composed.tag), ['A', 'B']);
  a.observe({ scopeId: S1, sequence: 1, event: 'send-start', method: 'GET', body: 'payload-bytes', authorization: 'AKIA-SECRET' });
  const text = JSON.stringify(l.snapshot());
  assert.ok(!text.includes('AKIA-SECRET') && !text.includes('payload-bytes'));
});

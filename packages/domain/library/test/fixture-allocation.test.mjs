import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FIXTURE_ALLOCATION_CHARGES,
  assertIntentReplay,
  chargeAllocation,
  createFixtureOwner,
  createFixturePublisherPermission,
  reserveContinuationIntent,
  reserveOpeningIntent,
  reserveReferenceIntent,
  assertOperationBoundToIntent,
} from '../test-dist/fixtures/admission.js';
import { composeFixture } from '../test-dist/fixtures/composition.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hex = (c) => c.repeat(64);
const KIB = 1024;
const GROUP = 1776 * KIB;
const code = (c) => ({ code: c });

function text(statement) {
  return statement.queryChunks.map((c) => (c && Array.isArray(c.value) ? c.value.join('') : '?')).join('').replace(/\s+/g, ' ');
}
function gateRow(over = {}) {
  return { id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0,
    reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0, ...over };
}
/** Recording stub; `tables` supplies existing rows by SELECT-table substring. */
function recorder(tables = {}) {
  const log = [];
  return {
    log,
    tx: {
      async execute(statement) {
        const t = text(statement);
        log.push(t);
        if (t.includes('FROM fixture_allocation')) return { rows: [gateRow()] };
        for (const [needle, rows] of Object.entries(tables)) if (t.includes(needle) && t.includes('SELECT')) return { rows };
        return { rows: [] };
      },
    },
  };
}
const mutating = (log) => log.filter((l) => /UPDATE fixture_allocation|INSERT|count\(\*\)/.test(l));

test('fixed constant: operation group is exactly 1776 KiB and sums to the PROOF 1.1 arithmetic', () => {
  assert.equal(64 + 128 + 1024 + 512 + 32 + 16, 1776);
  assert.equal(FIXTURE_ALLOCATION_CHARGES.continuation.bytes, 2048 * KIB + GROUP);
  assert.equal(FIXTURE_ALLOCATION_CHARGES.opening.bytes, 2048 * KIB + 64 * KIB + GROUP);
  assert.equal(FIXTURE_ALLOCATION_CHARGES.reference.bytes, 2048 * KIB);
  assert.deepEqual(FIXTURE_ALLOCATION_CHARGES.opening.deltas, { opening: 1, campaign: 1, operation: 1 });
  assert.deepEqual(FIXTURE_ALLOCATION_CHARGES.continuation.deltas, { operation: 1 });
  assert.deepEqual(FIXTURE_ALLOCATION_CHARGES.reference.deltas, { reference: 1 });
  // conservative global upper bound: 20 intents, 4 campaigns, 12 op groups, 8 owners, 128 permissions + singleton
  const kib = 20 * 2048 + 4 * 64 + 12 * 1776 + 8 * 16 + 128 * 16;
  assert.equal(kib, 64704);
  assert.ok(kib + 4 < 65536);
});

test('caller-supplied operation-group size is gone from the signatures and ignored', async () => {
  const { tx, log } = recorder({ 'FROM fixture_owner': [{ id: 'o', enabled: true, epoch: 0 }] });
  const row = await reserveContinuationIntent(tx, {
    ownerId: 'o', clientKey: 'k', intentId: id(1), requestCanonical: '[]', requestDigest: hex('a'),
    sourceCapture: '{}', issuerCapture: '[]', reservedOperationId: id(2), operationGroupBytes: 1n,
  });
  assert.equal(row.originalOperationGroupBytes, BigInt(GROUP));
  const update = log.find((l) => l.includes('UPDATE fixture_allocation'));
  assert.ok(update);
});

test('charging is monotonic with no refund; cap and per-kind counts refuse without mutating', async () => {
  const g0 = { ownerReservedCount: 0, openingReservedCount: 0, referenceReservedCount: 0, operationReservedCount: 0,
    campaignReservedCount: 0, usedBytes: 4096n, maxBytes: 67108864n };
  let g = g0;
  for (let i = 0; i < 4; i += 1) g = chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.opening);
  assert.equal(g.openingReservedCount, 4);
  assert.equal(g.campaignReservedCount, 4);
  assert.equal(g.operationReservedCount, 4);
  assert.throws(() => chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.opening), code('limit-exceeded'));
  assert.equal(g.openingReservedCount, 4); // refusal leaves counters; a failed key never refunds
  for (let i = 0; i < 8; i += 1) g = chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.continuation);
  assert.equal(g.operationReservedCount, 12);
  assert.throws(() => chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.continuation), code('limit-exceeded'));
  const low = { ...g0, maxBytes: 4096n + BigInt(2048 * KIB) };
  assert.throws(() => chargeAllocation(low, FIXTURE_ALLOCATION_CHARGES.continuation), code('limit-exceeded'));
  assert.equal(chargeAllocation(low, FIXTURE_ALLOCATION_CHARGES.reference).usedBytes, low.maxBytes);
  assert.ok(g.usedBytes >= g0.usedBytes);
  assert.ok(!Object.keys(await import('../test-dist/fixtures/admission.js')).some((k) => /refund|release.*alloc/i.test(k)));
});

test('owner exact replay returns original with no charge statement', async () => {
  const { tx, log } = recorder({ 'FROM fixture_owner': [{ id: 'o', enabled: true, epoch: 3 }] });
  const row = await createFixtureOwner(tx, 'o');
  assert.equal(row.epoch, 3);
  assert.ok(log[0].includes('fixture_allocation'));
  assert.deepEqual(mutating(log), []);
});

test('owner first create charges once after the gate', async () => {
  const { tx, log } = recorder();
  await createFixtureOwner(tx, 'o');
  assert.equal(log.filter((l) => l.includes('UPDATE fixture_allocation')).length, 1);
  assert.equal(log.filter((l) => l.includes('INSERT INTO fixture_owner')).length, 1);
});

const permInput = { permissionId: id(5), ownerId: 'o', permissionKind: 'author', purpose: 'world', collectionId: id(6) };
const permRow = { id: id(5), owner_id: 'o', permission_kind: 'author', purpose: 'world', collection_id: id(6),
  release_id: null, reserved_collection_id: null, epoch: 1 };

test('permission exact replay precedes count/charge; changed immutable field conflicts', async () => {
  const tables = { 'FROM fixture_owner': [{ id: 'o', enabled: true, epoch: 0 }], 'FROM fixture_publisher_permission WHERE id': [permRow] };
  const ok = recorder(tables);
  const out = await createFixturePublisherPermission(ok.tx, permInput);
  assert.equal(out.permissionId, id(5));
  assert.deepEqual(mutating(ok.log), []);
  assert.ok(!ok.log.some((l) => l.includes('count(*)')));
  for (const change of [{ collectionId: id(9) }, { purpose: 'rules' }, { permissionKind: 'attach', releaseId: id(7), reservedCollectionId: id(8) }]) {
    const bad = recorder(tables);
    await assert.rejects(() => createFixturePublisherPermission(bad.tx, { ...permInput, ...change }), (e) => ['conflict', 'invalid-input'].includes(e.code));
    assert.deepEqual(mutating(bad.log), []);
  }
  const bad = recorder({ ...tables, 'FROM fixture_publisher_permission WHERE id': [{ ...permRow, owner_id: 'p' }] });
  await assert.rejects(() => createFixturePublisherPermission(bad.tx, permInput), code('conflict'));
});

const common = { ownerId: 'o', clientKey: 'k', intentId: id(1), requestCanonical: '["a",1]', requestDigest: hex('a'),
  sourceCapture: '{"s":1}', issuerCapture: '[]' };
const stored = (extra) => ({ id: id(1), owner_id: 'o', client_key: 'k', state: 'reserved', original_request: '["a",1]', request_digest: hex('a'),
  reserved_operation_id: null, reserved_campaign_id: null, reserved_reference_release_id: null, source_capture: '{"s":1}',
  issuer_capture: '[]', original_operation_group_bytes: null, ...extra });
const ownerOk = { 'FROM fixture_owner': [{ id: 'o', enabled: true, epoch: 0 }] };

test('intent replay compares every immutable field; exact replay has no charge; any change conflicts', async () => {
  const cases = [
    ['opening', (i) => reserveOpeningIntent(i.tx, { ...common, reservedCampaignId: id(3), reservedOperationId: id(2) }),
      stored({ kind: 'opening', reserved_operation_id: id(2), reserved_campaign_id: id(3), original_operation_group_bytes: String(GROUP) }),
      [{ reservedCampaignId: id(9) }, { reservedOperationId: id(9) }]],
    ['continuation', (i, o = {}) => reserveContinuationIntent(i.tx, { ...common, reservedOperationId: id(2), ...o }),
      stored({ kind: 'continuation', reserved_operation_id: id(2), original_operation_group_bytes: String(GROUP) }),
      [{ reservedOperationId: id(9) }]],
    ['reference', (i, o = {}) => reserveReferenceIntent(i.tx, { ...common, reservedReferenceReleaseId: id(4), ...o }),
      stored({ kind: 'reference', reserved_reference_release_id: id(4) }),
      [{ reservedReferenceReleaseId: id(9) }]],
  ];
  for (const [name, run, row] of cases) {
    const r = recorder({ ...ownerOk, 'FROM fixture_intent': [row] });
    const out = await run(r);
    assert.equal(out.kind, name);
    assert.deepEqual(mutating(r.log), [], name);
  }
  const variants = [{ requestCanonical: '["a",2]' }, { requestDigest: hex('b') }, { sourceCapture: '{"s":2}' }, { issuerCapture: '[1]' }, { intentId: id(77) }];
  for (const [name, run, row] of cases.slice(1)) {
    for (const v of variants) {
      const r = recorder({ ...ownerOk, 'FROM fixture_intent': [row] });
      const call = name === 'continuation' ? reserveContinuationIntent(r.tx, { ...common, ...v, reservedOperationId: id(2) })
        : reserveReferenceIntent(r.tx, { ...common, ...v, reservedReferenceReleaseId: id(4) });
      await assert.rejects(() => call, code('conflict'), name + JSON.stringify(v));
      assert.deepEqual(mutating(r.log), []);
    }
  }
  const r = recorder({ ...ownerOk, 'FROM fixture_intent': [cases[0][2]] });
  await assert.rejects(() => reserveOpeningIntent(r.tx, { ...common, reservedCampaignId: id(9), reservedOperationId: id(2) }), code('conflict'));
  const kindFlip = recorder({ ...ownerOk, 'FROM fixture_intent': [{ ...cases[1][2], kind: 'opening' }] });
  await assert.rejects(() => reserveContinuationIntent(kindFlip.tx, { ...common, reservedOperationId: id(2) }), code('conflict'));
});

test('pure assertIntentReplay: group bytes difference conflicts', () => {
  const a = { id: id(1), ownerId: 'o', clientKey: 'k', kind: 'continuation', state: 'reserved', originalRequest: 'x', requestDigest: hex('a'),
    reservedOperationId: id(2), reservedCampaignId: null, reservedReferenceReleaseId: null, sourceCapture: 's', issuerCapture: 'i', originalOperationGroupBytes: BigInt(GROUP) };
  assertIntentReplay(a, { ...a, state: 'admitted' });
  assert.throws(() => assertIntentReplay(a, { ...a, originalOperationGroupBytes: 1n }), code('conflict'));
});

test('materialization needs the original fixed retained reservation and adds no charge', () => {
  const capture = JSON.stringify({ reservation: { scope: { ownerId: 'o', campaignId: id(3), operationId: id(2), missionId: id(6) }, sceneId: id(7), budgetId: id(9) } });
  const intent = { id: id(1), ownerId: 'o', clientKey: 'k', kind: 'continuation', state: 'reserved', originalRequest: 'x', requestDigest: hex('a'),
    reservedOperationId: id(2), reservedCampaignId: null, reservedReferenceReleaseId: null, sourceCapture: capture, issuerCapture: '[]', originalOperationGroupBytes: BigInt(GROUP) };
  const op = { id: id(2), campaignId: id(3), ownerId: 'o', sceneId: id(7), reservedMissionId: id(6), budgetId: id(9), intentId: id(1), grantVector: '[]' };
  assert.doesNotThrow(() => assertOperationBoundToIntent(op, intent));
  assert.throws(() => assertOperationBoundToIntent(op, { ...intent, originalOperationGroupBytes: null }), code('corrupt'));
  assert.throws(() => assertOperationBoundToIntent(op, { ...intent, originalOperationGroupBytes: 1n }), code('corrupt'));
});

test('composeFixture always installs the observation wrapper (no barrier), records violations and observer errors', async () => {
  let txRuns = 0;
  const base = {
    db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {},
    async transaction(_policy, run) { txRuns += 1; return run({}); },
  };
  const delegate = (e) => { if (e.sequence === 99) throw new Error('observer boom'); };
  const res = composeFixture({ actor: 'actor-a', database: base, namespaces: [], executor: { executorId: 'alloc-test', deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] }, observeOrigin: delegate });
  assert.notEqual(res.database, base);
  assert.deepEqual(res.observations.originUnderTransaction, []);
  const evt = (sequence) => ({ scopeId: id(1), sequence, event: 'send-start', method: 'GET' });
  res.observeOrigin(evt(1));
  assert.equal(res.observations.originUnderTransaction.length, 0);
  await res.database.transaction({ name: 'p' }, async () => { res.observeOrigin(evt(2)); });
  assert.equal(txRuns, 1);
  assert.deepEqual(res.observations.originUnderTransaction.map((e) => e.sequence), [2]);
  res.observeOrigin(evt(99));
  assert.equal(res.observations.observerErrors.length, 1);
  assert.match(String(res.observations.observerErrors[0]), /observer boom/);
  assert.equal(res.observations.origin.length, 3);
});

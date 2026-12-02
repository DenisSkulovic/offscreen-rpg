import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_CAPACITY_CASES, CAPACITY_CONTRACT, evaluateNativeCapacityCase, runNativeCapacityCase,
  buildCompleteRowSelect, rowFromSql, verifyChargeRows, expectedChargeKeys, EXPECTED_CHARGE, CAPACITY_POLICIES, createCapacitySeedPort, measureCompleteRow, registryColumns, registryTables, independentAllocationRowBytes,
} from '../test-dist/fixtures/native-capacity.js';
import { ROW_COLUMNS, measureRowBytes } from '../dist/internal/row-accounting.js';
import { FIXTURE_COLUMNS, measureFixtureRowBytes } from '../test-dist/fixtures/row-accounting.js';

describe('native-capacity registry (offline, no connection)', () => {
  it('unique ids/budgets, bounded, >=3 discriminators incl row and origin counts', () => {
    const ids = NATIVE_CAPACITY_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_CAPACITY_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_CAPACITY_CASES) {
      assert.ok(['LIB-A6', 'LIB-A7'].includes(c.proof));
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /row/i.test(d.id)), c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
    }
    assert.deepEqual(CAPACITY_CONTRACT.perOp, { invocation: 32, consultation: 64, body: 1, result: 1 });
    assert.equal(CAPACITY_CONTRACT.maxWriteUnits, 1024);
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-over-cap-no-origin');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeCapacityCase(def, all).status, 'PASS');
    const { originDelta, ...missing } = all; void originDelta;
    assert.equal(evaluateNativeCapacityCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, originDelta: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeCapacityCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeCapacityCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeCapacityCase(NATIVE_CAPACITY_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

describe('row-measure helper agrees with the codecs on complete synthetic rows', () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  it('production: complete select, SQL-name mapping, NUL canonical text, equals codec and independent array', () => {
    assert.equal(buildCompleteRowSelect('production', 'library_budget_charge'),
      'SELECT id, budget_id, charge_kind, logical_key, binding_canonical, binding_digest, units, charged_bytes FROM library_budget_charge');
    const canonical = JSON.stringify(['a"\\', 'nul\u0000x', 'é']);
    assert.ok(canonical.includes('\\u0000'));
    const sql = { id: uuid, budget_id: uuid, charge_kind: 'opening', logical_key: uuid, binding_canonical: canonical, binding_digest: 'f'.repeat(64), units: 3, charged_bytes: '12345' };
    const row = rowFromSql('production', 'library_budget_charge', sql);
    const measured = measureCompleteRow('production', 'library_budget_charge', row);
    assert.equal(measured, measureRowBytes('library_budget_charge', row));
    const independent = Buffer.byteLength(JSON.stringify([uuid, uuid, 'opening', uuid, JSON.parse(canonical), 'f'.repeat(64), 3, '12345']), 'utf8');
    assert.equal(measured, independent);
    assert.throws(() => rowFromSql('production', 'library_budget_charge', { id: uuid }), /incomplete-row/);
    assert.throws(() => registryColumns('production', 'nope; drop'), /unknown-registry-table/);
  });
  it('fixture: allocation row equals fixture codec and the independent allocation size', () => {
    const sql = { id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 1, reference_reserved_count: 0, operation_reserved_count: 1, campaign_reserved_count: 1 };
    const row = rowFromSql('fixture', 'fixture_allocation', sql);
    const measured = measureCompleteRow('fixture', 'fixture_allocation', row);
    assert.equal(measured, measureFixtureRowBytes('fixture_allocation', row));
    assert.equal(measured, independentAllocationRowBytes(sql));
  });
  it('registries are the actual production/fixture registries', () => {
    assert.deepEqual(registryTables('production'), Object.keys(ROW_COLUMNS));
    assert.deepEqual(registryTables('fixture'), Object.keys(FIXTURE_COLUMNS));
  });
});

import { CHARGE_UNITS, CHARGE_BYTES } from '../dist/internal/capacity.js';
import { FIXTURE_ALLOCATION_CHARGES } from '../test-dist/fixtures/admission.js';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const fillOf = () => ({
  references: [1, 2, 3, 4].map((i) => ({ intentId: U(i), collection: `world${i - 1}`, scopeId: U(100 + i) })),
  openings: [1, 2, 3, 4].map((i) => ({ intentId: U(10 + i), scopeId: U(200 + i), operationId: U(20 + i) })),
  continuationOperationIds: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => U(30 + i)),
});
const rowsOf = (fill) => expectedChargeKeys(fill).map((k) => ({
  budget_id: U(999), charge_kind: k.kind, logical_key: k.logicalKey,
  units: EXPECTED_CHARGE[k.kind].units, charged_bytes: String(EXPECTED_CHARGE[k.kind].bytes),
}));

describe('R12-08b exact 4/12/4 accounting (offline, actual-row verification)', () => {
  it('independent constants equal the D02 constants; 652 units and 256 MiB', () => {
    for (const k of ['opening', 'reference', 'operation']) {
      assert.equal(EXPECTED_CHARGE[k].units, CHARGE_UNITS[k]);
      assert.equal(EXPECTED_CHARGE[k].bytes, CHARGE_BYTES[k]);
    }
    const v = verifyChargeRows(rowsOf(fillOf()), expectedChargeKeys(fillOf()), U(999));
    assert.deepEqual(v, { setExact: true, everyRowExact: true, units: 652, bytes: '268435456', count: 20 });
    assert.equal(FIXTURE_ALLOCATION_CHARGES.reference.deltas.reference, 1);
  });
  it('off-by-one units, bytes mismatch, foreign key, missing/extra row, foreign budget are rejected', () => {
    const fill = fillOf(); const exp = expectedChargeKeys(fill);
    const ok = rowsOf(fill);
    const bad = (mut) => verifyChargeRows(mut(ok.map((r) => ({ ...r }))), exp, U(999));
    assert.equal(bad((r) => { r[0].units = 33; return r; }).everyRowExact, false);
    assert.equal(bad((r) => { r[0].units = 33; return r; }).units, 653);
    assert.equal(bad((r) => { r[5].charged_bytes = '8388607'; return r; }).everyRowExact, false);
    assert.equal(bad((r) => { r[2].logical_key = U(777); return r; }).setExact, false);
    assert.equal(bad((r) => r.slice(1)).setExact, false);
    assert.equal(bad((r) => [...r, { ...r[0], logical_key: U(778) }]).setExact, false);
    assert.equal(bad((r) => { r[3].budget_id = U(1); return r; }).everyRowExact, false);
    assert.equal(bad((r) => { r[0].charge_kind = 'operation'; return r; }).everyRowExact, false);
  });
  it('max-group discriminators: PASS exact; off-by-one/conflated layer FAIL; missing HOLD', () => {
    const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-max-group-accounting');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(all.budgetUnitsCharged, 652); assert.equal(all.chargeRowBytesSum, '268435456');
    assert.equal(all.extraRefusalLayer, 'fixture-allocation');
    assert.equal(evaluateNativeCapacityCase(def, all).status, 'PASS');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, budgetUnitsCharged: 651 }).status, 'FAIL');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, chargeRowBytesSum: '268435457' }).status, 'FAIL');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, extraRefusalLayer: 'd02-budget' }).status, 'FAIL');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, extraGroupOriginDelta: 1 }).status, 'FAIL');
    const { extraRefusalLayer, ...missing } = all; void extraRefusalLayer;
    assert.equal(evaluateNativeCapacityCase(def, missing).status, 'HOLD');
  });
  it('barrier policy names: opening uses library.opening (never library.mutation); failed key is reference reserve ACK suppression', () => {
    const co = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-charge-before-effect-no-post-charge');
    assert.equal(co.routes[0].policyName, 'library.opening');
    assert.equal(co.routes[0].policyName, CAPACITY_POLICIES.opening);
    assert.notEqual(co.routes[0].policyName, 'library.mutation');
    const fk = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-failed-key-retained-no-refund');
    assert.deepEqual(fk.routes[0], { policyName: 'library.reference', ordinal: 0, edge: 'after-commit', action: 'suppress-ack' });
    assert.equal(fk.discriminators.find((d) => d.id === 'ackLossCode').expected, 'db:commit-unknown');
  });
  it('seed port: real lifecycle sequence 4 refs/4 openings/8 publishes/8 continuations, 8 scopes; 5th is a successor on world0; later stubs HOLD', async () => {
    const calls = [];
    const world = (i) => ({ intentId: U(i), members: [{ path: 'a' }], reserved: { scope: { scopeId: U(100 + i) }, composed: {}, ownerId: 'o' } });
    let w = 0; let o = 0; let c = 0;
    const lc = {
      allocator: { assertAvailable: (k) => calls.push(`avail:${k}`) },
      reserveReference: async (_id, opt) => { calls.push(`reserveRef:${opt.collection}:${opt.release ?? 'W1'}`); return { opt }; },
      admitReference: async (r) => (r.opt.successor ? r : world(++w)),
      reserveOpening: async (wd, opt) => ({ wd, opt }),
      openMission: async (r) => { calls.push(`open:${r.opt.collection}`); return { admitted: { reserved: { intentId: U(10 + (++o)), scope: { scopeId: U(200 + o) } } }, scope: { operationId: U(20 + o) }, ctx: { tag: 'o' } }; },
      publish: async (ctx) => { calls.push('publish'); return { ctx }; },
      continueMission: async () => ({ ctx: { scope: { operationId: U(30 + (++c)) } } }),
    };
    const stage = await createCapacitySeedPort(lc).seedCapacityStage('a6-max-group-accounting');
    const fill = await stage.fillMaxGroups();
    assert.deepEqual([fill.references.length, fill.openings.length, fill.continuationOperationIds.length], [4, 4, 8]);
    assert.equal(calls.filter((x) => x === 'publish').length, 8);
    assert.equal(calls[0], 'avail:8');
    assert.equal(new Set([...fill.references.map((r) => r.scopeId), ...fill.openings.map((x) => x.scopeId)]).size, 8);
    assert.equal(verifyChargeRows(rowsOf(fill), expectedChargeKeys(fill)).units, 652);
    await stage.extraGroup();
    assert.equal(calls.at(-1), 'reserveRef:world0:W2');
    for (const m of ['settleReserved', 'newReserveAtZero', 'overCap', 'losingKey', 'seedWorstShapes']) {
      assert.throws(() => stage[m](), (e) => /seed-unimplemented:R12-08[cd]-pending/.test(e.code));
    }
    assert.throws(() => stage.races, { code: /seed-unimplemented:R12-08c-pending:races/ });
  });
});

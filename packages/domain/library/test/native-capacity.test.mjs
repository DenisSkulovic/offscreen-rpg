import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_CAPACITY_CASES, CAPACITY_CONTRACT, evaluateNativeCapacityCase, runNativeCapacityCase,
  buildCompleteRowSelect, rowFromSql, measureCompleteRow, registryColumns, registryTables, independentAllocationRowBytes,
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

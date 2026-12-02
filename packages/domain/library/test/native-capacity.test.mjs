import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_CAPACITY_CASES, CAPACITY_CONTRACT, evaluateNativeCapacityCase, runNativeCapacityCase,
  buildCompleteRowSelect, rowFromSql, verifyChargeRows, expectedChargeKeys, EXPECTED_CHARGE, CAPACITY_POLICIES, createCapacitySeedPort, seedLastUnit, seedLastSlot, seedLastBytes, raceTwo, FIRST_RESERVE, FIXTURE_RESERVE_POLICY, measureCompleteRow, registryColumns, registryTables, independentAllocationRowBytes,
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
    for (const m of ['seedWorstShapes']) {
      await assert.rejects(() => stage[m](), { code: 'seed-unimplemented:aggregate-obligation:needs-four-family-receipts' });
    }
    // R12-08c members are real now: not-seeded refusals (never a silent pass), not the pending stub
    await assert.rejects(() => stage.settleReserved(), { code: 'zero-unallocated-not-seeded' });
    await assert.rejects(() => stage.newReserveAtZero(), { code: 'zero-unallocated-not-seeded' });
    assert.throws(() => stage.races, { code: /seed-unimplemented:R12-08c-pending:races/ });
  });
});

import { caseBudgetMaxWriteUnits, caseFixtureMaxBytes, byteRacePreseedUsedBytes, insertFixtureBudget } from '../test-dist/fixtures/native-seeds.js';

describe('R12-08c race and reduced-budget seeds (offline fake lifecycle)', () => {
  const fakeLc = ({ maxUnits = 32, charged = 0, alloc = { max_bytes: '0', used_bytes: '0', reference_reserved_count: 3 } } = {}) => {
    const log = [];
    let sealed = false;
    const guard = (name, fn) => async (...a) => { if (sealed) throw new Error(`lifecycle-used-during-race:${name}`); log.push(name); return fn(...a); };
    return {
      log, seal: () => { sealed = true; }, nonce: 'n',
      reserveReference: guard('reserve', async (_c, o) => ({ ownerId: o.ownerId ?? 'env', intentId: `i-${o.collection}` })),
      planReference: guard('plan', async (_c, o) => ({ ownerId: o.ownerId, data: { collection: o.collection } })),
      withSession: guard('session', async (_l, run) => run({ query: async (t) => ({ rows: [/library_fixture_budget/.test(t) ? { max_write_units: maxUnits, write_units_charged: charged } : alloc] }) })),
    };
  };
  const composedOf = (calls) => ({ service: { reference: { prepareReference: async (id) => { calls.push(id); } } }, database: { transaction: async (p, fn) => { calls.push(p.name); return fn({}); } } });

  it('budget maxima: 32 / 97 / 32 only for the three cases; normal cases 1024; fixture max bytes from actual charges', () => {
    assert.equal(caseBudgetMaxWriteUnits('a6-budget-race-last-unit'), 32);
    assert.equal(caseBudgetMaxWriteUnits('a6-zero-unallocated-settlement'), 97);
    assert.equal(caseBudgetMaxWriteUnits('a6-max-group-accounting'), 1024);
    assert.equal(97, EXPECTED_CHARGE.reference.units + EXPECTED_CHARGE.opening.units + EXPECTED_CHARGE.operation.units);
    const c = FIXTURE_ALLOCATION_CHARGES;
    assert.equal(byteRacePreseedUsedBytes(), 4096n + 2n * BigInt(c.owner.bytes + c.permission.bytes));
    assert.equal(caseFixtureMaxBytes('a6-global-race-last-bytes'), byteRacePreseedUsedBytes() + BigInt(c.reference.bytes));
    assert.equal(caseFixtureMaxBytes('a6-global-race-last-slot'), undefined);
  });
  it('insertFixtureBudget is a plain INSERT carrying the reduced max (never an UPDATE)', async () => {
    const seen = [];
    await insertFixtureBudget({ execute: async (q) => { seen.push(q); } }, 'b', 32);
    const text = JSON.stringify(seen[0].queryChunks.map((x) => (typeof x === 'object' && x !== null && 'value' in x ? x.value : x)));
    assert.match(text, /INSERT INTO library_fixture_budget/);
    assert.doesNotMatch(text, /UPDATE/i);
    assert.deepEqual(seen[0].queryChunks.filter((x) => typeof x === 'number'), [4, 12, 4, 32]);
  });
  it('last-unit race: reference policy (not mutation), two distinct actors/intents, ops use no lifecycle', async () => {
    assert.equal(FIRST_RESERVE.policyName, 'library.reference');
    const lc = fakeLc();
    const pair = await seedLastUnit(lc, 'a6-budget-race-last-unit');
    assert.equal(pair.policyName, 'library.reference'); assert.equal(pair.ordinal, 0);
    assert.notEqual(pair.actors[0], pair.actors[1]);
    lc.seal();
    const calls = [];
    await pair.ops[0](composedOf(calls)); await pair.ops[1](composedOf(calls));
    assert.deepEqual(calls, ['i-raceA', 'i-raceB']);
  });
  it('last-unit: wrong max on readback or already charged budget is refused (cap never modified)', async () => {
    await assert.rejects(() => seedLastUnit(fakeLc({ maxUnits: 1024 }), 'x'), { code: 'last-unit-budget-not-fresh-32' });
    await assert.rejects(() => seedLastUnit(fakeLc({ charged: 32 }), 'x'), { code: 'last-unit-budget-not-fresh-32' });
  });
  it('last slot: three retained intents then two initialized actors; counter must be exactly 3', async () => {
    const lc = fakeLc();
    const pair = await seedLastSlot(lc, 'a6-global-race-last-slot');
    assert.deepEqual(lc.log.filter((x) => x === 'reserve').length, 3);
    assert.equal(lc.log.filter((x) => x === 'plan').length, 2);
    assert.equal(pair.counter, 'reference'); assert.equal(pair.policyName, FIXTURE_RESERVE_POLICY);
    await assert.rejects(() => seedLastSlot(fakeLc({ alloc: { reference_reserved_count: 2 } }), 'x'), { code: 'last-slot-counter-not-three' });
  });
  it('last bytes: exact remaining = one reference intent charge; any other allocation refused', async () => {
    const used = byteRacePreseedUsedBytes();
    const max = caseFixtureMaxBytes('a6-global-race-last-bytes');
    const ok = fakeLc({ alloc: { max_bytes: String(max), used_bytes: String(used) } });
    const pair = await seedLastBytes(ok, 'a6-global-race-last-bytes');
    assert.notEqual(pair.actors[0], pair.actors[1]);
    await assert.rejects(() => seedLastBytes(fakeLc({ alloc: { max_bytes: String(max + 1n), used_bytes: String(used) } }), 'a6-global-race-last-bytes'), { code: 'last-bytes-allocation-not-exact' });
    await assert.rejects(() => seedLastBytes(fakeLc({ alloc: { max_bytes: String(max), used_bytes: String(used + 1n) } }), 'a6-global-race-last-bytes'), { code: 'last-bytes-allocation-not-exact' });
    await assert.rejects(() => seedLastBytes(ok, 'other-case'), { code: 'last-bytes-allocation-not-exact' });
  });
  it('raceTwo refuses the same actor twice and a pair with no actors before any composition', async () => {
    const host = { compose: () => { throw new Error('composed'); } };
    await assert.rejects(() => raceTwo('r', host, { policyName: 'p', ordinal: 0, ops: [async () => {}, async () => {}], actors: ['a', 'a'] }), { code: 'race-actors-not-distinct' });
    await assert.rejects(() => raceTwo('r', host, { policyName: 'p', ordinal: 0, ops: [async () => {}, async () => {}] }), { code: 'race-actors-not-distinct' });
  });
  it('raceTwo binds each composition to its own actor override', async () => {
    const seen = [];
    const host = { compose: (i) => { seen.push(i.actor); throw new Error('stop'); } };
    await assert.rejects(() => raceTwo('r', host, { policyName: 'p', ordinal: 0, ops: [async () => {}, async () => {}], actors: ['A', 'B'] }), /stop/);
    assert.deepEqual(seen, ['A']);
  });
  it('stage pre-seeds by case: losing key / zero-unallocated seeds consume budget via real lifecycle calls', async () => {
    const calls = [];
    const lc = { reserveReference: async (_c, o) => { calls.push(`reserve:${o.collection}`); return { collection: o.collection }; }, admitReference: async (r) => { calls.push(`admit:${r.collection}`); return r; },
      reserveOpening: async () => ({}), openMission: async () => ({ ctx: {} }), publish: async () => { calls.push('publish'); }, allocator: { assertAvailable() {} } };
    const port = createCapacitySeedPort(lc);
    const stage = await port.seedCapacityStage('a6-zero-unallocated-settlement');
    assert.deepEqual(calls, ['reserve:extra', 'reserve:world', 'admit:world']);
    await stage.settleReserved();
    assert.equal(calls.at(-1), 'publish');
    calls.length = 0;
    await port.seedCapacityStage('a6-losing-key-retained');
    assert.deepEqual(calls, ['reserve:winner', 'admit:winner']);
  });
});

describe('R12-08d per-operation cap seeds (offline fake lifecycle)', () => {
  const CAP = { invocation: 32, consultation: 64 };
  const rig = (over = {}) => {
    const log = [];
    const counts = { issue: 0, consult: 0 };
    const ctx = { grants: [['att']], tag: 'ctx' };
    const lc = {
      reserveReference: async () => ({}), admitReference: async (r) => r, reserveOpening: async () => ({}),
      openMission: async () => ({ ctx }),
      list: async () => [{ path: 'world/README.md', handle: 'h' }],
      issue: async (_c, m) => {
        if (counts.issue >= CAP.invocation) { log.push('issue-refused'); throw Object.assign(new Error('x'), { code: 'limit-exceeded' }); }
        counts.issue += 1; log.push('issue');
        return { request: { invocationId: `i${counts.issue}`, mutation: m }, binding: { expectedFence: 0 }, stageBefore: { fence: 0 } };
      },
      consult: async (_c, i) => {
        if (counts.consult >= CAP.consultation) throw new Error('consult-after-cap-must-not-be-used');
        counts.consult += 1; log.push(`read+record:${i.offset}`);
        return { record: { consultationId: `c${counts.consult}` } };
      },
      authorizedRead: async () => { log.push('read'); return { r: 1 }; },
      recordConsultationFrom: async () => {
        if (counts.consult >= CAP.consultation) { log.push('record-refused'); throw Object.assign(new Error('x'), { code: 'limit-exceeded' }); }
        counts.consult += 1;
      },
      storeSceneBody: async (_c, scene) => { log.push(`body:${scene.title}`); if (counts.body) throw Object.assign(new Error('x'), { code: 'conflict' }); counts.body = 1; },
      prepareScene: async () => { log.push('prepare'); return { tag: 'prepared' }; },
      storeChangedResult: async (p) => { log.push(`changed-result:${p.tag}`); const e = new Error('conflict'); e.code = 'conflict'; throw e; },
      ...over,
    };
    return { lc, log, counts };
  };
  const stageOf = async (r, id) => createCapacitySeedPort(r.lc).seedCapacityStage(id);

  it('invocation: 32 distinct issued at fence 0 (never executed), 33rd refused with limit-exceeded', async () => {
    const r = rig(); const st = await stageOf(r, 'a6-per-op-invocation-cap');
    await st.perOp.fill('invocation');
    assert.equal(r.counts.issue, 32);
    await assert.rejects(() => st.perOp.exceed('invocation'), { code: 'limit-exceeded' });
    assert.equal(r.counts.issue, 32);
    assert.ok(!r.log.includes('run'));
  });
  it('invocation: non-distinct ids or fence mismatch fail the seed (no weakened fill)', async () => {
    const r = rig({ issue: async () => ({ request: { invocationId: 'same' }, binding: { expectedFence: 0 }, stageBefore: { fence: 0 } }) });
    await assert.rejects(async () => (await stageOf(r, 'a6-per-op-invocation-cap')).perOp.fill('invocation'), { code: 'per-op-invocation-ids-not-distinct' });
    const r2 = rig({ issue: async () => ({ request: { invocationId: 'a' }, binding: { expectedFence: 1 }, stageBefore: { fence: 0 } }) });
    await assert.rejects(async () => (await stageOf(r2, 'a6-per-op-invocation-cap')).perOp.fill('invocation'), { code: 'per-op-fence-mismatch' });
  });
  it('consultation: 64 distinct reads recorded; the 65th read is performed in prepareExceed BEFORE the refused record', async () => {
    const r = rig(); const st = await stageOf(r, 'a6-per-op-consultation-cap');
    await st.perOp.fill('consultation');
    assert.equal(r.counts.consult, 64);
    await assert.rejects(() => st.perOp.exceed('consultation'), { code: 'per-op-consultation-read-missing' });
    await st.perOp.prepareExceed('consultation');
    assert.equal(r.log.at(-1), 'read');
    await assert.rejects(() => st.perOp.exceed('consultation'), { code: 'limit-exceeded' });
    assert.deepEqual(r.log.slice(-2), ['read', 'record-refused']);
    assert.equal(r.counts.consult, 64);
    // other kinds have no pre-read
    await st.perOp.prepareExceed('invocation'); assert.equal(r.log.filter((x) => x === 'read').length, 1);
  });
  it('consultation: duplicate consultation ids fail the fill', async () => {
    const r = rig({ consult: async () => ({ record: { consultationId: 'dup' } }) });
    await assert.rejects(async () => (await stageOf(r, 'a6-per-op-consultation-cap')).perOp.fill('consultation'), { code: 'per-op-consultation-ids-not-distinct' });
  });
  it('body: one body stored, changed duplicate (same key, recomputed content) refused conflict', async () => {
    const r = rig(); const st = await stageOf(r, 'a6-per-op-body-duplicate');
    await st.perOp.fill('body');
    await assert.rejects(() => st.perOp.exceed('body'), { code: 'conflict' });
    assert.deepEqual(r.log, ['body:Per-op body', 'body:Per-op body changed']);
  });
  it('result: fill runs real prepare; changed-duplicate exceed goes through the lifecycle storeChangedResult seam (production conflict)', async () => {
    const r = rig(); const st = await stageOf(r, 'a6-per-op-result-duplicate');
    await st.perOp.fill('result');
    assert.equal(r.log.at(-1), 'prepare');
    await assert.rejects(() => st.perOp.exceed('result'), { code: 'conflict' });
    assert.equal(r.log.at(-1), 'changed-result:prepared');
  });
  it('result NEGATIVE: exceed before fill is a seed error, not a fabricated refusal', async () => {
    const r = rig(); const st = await stageOf(r, 'a6-per-op-result-duplicate');
    await assert.rejects(() => st.perOp.exceed('result'), { code: 'per-op-result-not-prepared' });
    assert.ok(!r.log.some((x) => x.startsWith('changed-result')));
  });
  it('missing mission => explicit HOLD for non per-op case stages', async () => {
    const st = await createCapacitySeedPort({ reserveReference: async () => ({}), allocator: { assertAvailable() {} } }).seedCapacityStage('a6-over-cap-no-origin');
    await assert.rejects(() => st.perOp.fill('invocation'), { code: /seed-unimplemented:R12-08d-pending:perOp/ });
  });
});

import { SELECTED_TWO_ATTEMPT_SQL } from '../test-dist/fixtures/native-capacity.js';
describe('R12-08e worst-shape selected-slot SQL', () => {
  it('requires one two-attempt slot and attempt_count = actual max; not every slot', () => {
    const q = SELECTED_TWO_ATTEMPT_SQL('library_mutation');
    assert.match(q, /EXISTS \(SELECT 1 FROM jsonb_array_elements/);
    assert.match(q, /t\.attempt_count = \(SELECT max\(jsonb_array_length/);
    assert.doesNotMatch(q, /NOT EXISTS/);
    assert.doesNotMatch(q, /<> 2/);
  });
});

import { readFileSync } from 'node:fs';
import { parseMigrationCatalog, readMigrationSql, compareCatalog, validateResourceSnapshot } from '../test-dist/fixtures/native-catalog.js';

describe('A7 catalog expectation from migrations (offline)', () => {
  const sql = readMigrationSql();
  const exp = sql && parseMigrationCatalog(sql);
  const cpl = (e) => ({
    tables: [...e.tables],
    constraints: e.constraints.map((c) => ({ name: c.name, table: c.table, type: c.type, columns: c.columns, refTable: c.refTable ?? null, refColumns: c.refColumns ?? [],
      def: (c.literals ?? []).map((l) => `'${l}'`).join(' ') })),
    indexes: e.indexes.filter((i) => true).map((i) => ({ ...i })),
    collations: Object.fromEntries(e.cCollated.map((k) => [k, 'C'])),
  });
  it('parses the committed migrations to a nonempty exact expectation', () => {
    assert.ok(exp, 'migrations located');
    assert.equal(exp.tables.length, 20);
    assert.ok(exp.constraints.some((c) => c.type === 'f') && exp.constraints.some((c) => c.type === 'c') && exp.indexes.length === 5);
    assert.ok(exp.constraints.some((c) => c.name === 'library_member_version_revision_id_sha256'), 'later migration applied');
    assert.ok(exp.cCollated.includes('library_member_slot.path'));
    assert.equal(compareCatalog(exp, cpl(exp)).constraintSetExact, true);
  });
  const ok = (v) => Object.entries(v).every(([k, x]) => (k === 'crossFkCount' ? x === 0 : x === true));
  it('faithful catalog is exact', () => assert.ok(ok(compareCatalog(exp, cpl(exp)))));
  it('missing constraint', () => {
    const a = cpl(exp); const v = compareCatalog(exp, { ...a, constraints: a.constraints.slice(1) });
    assert.equal(v.constraintSetExact, false); assert.equal(v.foreignKeyTargetsExact, false);
  });
  it('extra cross FK (fixture or legacy) is counted', () => {
    const a = cpl(exp);
    const v = compareCatalog(exp, { ...a, constraints: [...a.constraints, { name: 'x_fk', table: 'library_root', type: 'f', columns: ['id'], refTable: 'fixture_allocation', refColumns: ['id'], def: '' }] });
    assert.equal(v.crossFkCount, 1); assert.equal(v.constraintSetExact, false);
  });
  it('wrong collation', () => {
    const a = cpl(exp); const v = compareCatalog(exp, { ...a, collations: { ...a.collations, 'library_member_slot.path': 'default' } });
    assert.equal(v.collationExact, false);
  });
  it('missing index', () => {
    const a = cpl(exp); assert.equal(compareCatalog(exp, { ...a, indexes: a.indexes.slice(1) }).retainedIndexSetExact, false);
  });
  it('wrong fk target and check literal', () => {
    const a = cpl(exp);
    const i = a.constraints.findIndex((c) => c.type === 'f');
    const cs = a.constraints.map((c, j) => (j === i ? { ...c, refTable: 'library_stage', refColumns: ['zz'] } : c));
    assert.equal(compareCatalog(exp, { ...a, constraints: cs }).foreignKeyTargetsExact, false);
    const k = a.constraints.findIndex((c) => c.type === 'c' && (exp.constraints.find((e) => e.name === c.name).literals ?? []).length > 0);
    const cs2 = a.constraints.map((c, j) => (j === k ? { ...c, def: '' } : c));
    assert.equal(compareCatalog(exp, { ...a, constraints: cs2 }).checkLiteralsExact, false);
  });
  it('synthetic resource numbers are rejected', () => {
    const t = exp.tables; const good = { source: 'pg_total_relation_size+pg_current_wal_lsn', tableBytes: Object.fromEntries(t.map((x) => [x, '8192'])), walLsnBytes: '123456' };
    assert.equal(validateResourceSnapshot(good, t), true);
    assert.equal(validateResourceSnapshot({ ...good, source: 'synthetic' }, t), false);
    assert.equal(validateResourceSnapshot({ ...good, tableBytes: { ...good.tableBytes, [t[0]]: 8192 } }, t), false);
    assert.equal(validateResourceSnapshot({ ...good, tableBytes: { ...good.tableBytes, [t[0]]: '0' } }, t), false);
    assert.equal(validateResourceSnapshot({ ...good, tableBytes: Object.fromEntries(t.slice(1).map((x) => [x, '8192'])) }, t), false);
    assert.equal(validateResourceSnapshot({ ...good, walLsnBytes: 'x' }, t), false);
  });
  it('catalog case HOLDs when a migration discriminator is absent', () => {
    const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a7-catalog-registry-exact');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeCapacityCase(def, all).status, 'PASS');
    const { resourceSnapshotFromActualBytes, ...m } = all; void resourceSnapshotFromActualBytes;
    assert.equal(evaluateNativeCapacityCase(def, m).status, 'HOLD');
    assert.equal(evaluateNativeCapacityCase(def, { ...all, anyCrossOwnerFkCount: 1 }).status, 'FAIL');
  });
});

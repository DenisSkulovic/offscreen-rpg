// R12-08e sub-step 1a: opening/reference worst-shape stopped-holder families (offline, pure; NOT native).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_CAPACITY_CASES, assertIssuedFirstAttempt, twoAttemptObservations, evaluateWorstShapeAggregate, capacityRestartPortsOf,
  WORST_SHAPE_FAMILY_IDS, WORST_SHAPE_AGGREGATE_ID, WORST_SHAPE_AGGREGATE_HOLD, evaluateNativeCapacityCase,
} from '../test-dist/fixtures/native-capacity.js';
import * as J from '../test-dist/fixtures/native-journey.js';

const REV = 'a'.repeat(64);
const att = (n, exec, state, extra = {}) => ({ attemptNumber: n, attemptId: `at${n}`, permitId: `pm${n}`, executorId: exec, state, ...extra });
const issued = { originalItemId: 'i1', attemptCount: 1, attempts: [att(1, 'E1', 'issued')] };
const pristine = { originalItemId: 'i2', attemptCount: 0, attempts: [] };
const recovered = { originalItemId: 'i1', attemptCount: 2, attempts: [att(1, 'E1', 'retired-unknown'), att(2, 'E2', 'verified', { confirmedRef: { documentId: 'i1', revisionId: REV, generation: 1 } })] };

describe('worst-shape family custody registration', () => {
  for (const id of ['a6-worst-shape-opening', 'a6-worst-shape-reference']) {
    it(`${id}: independently selectable stopped-holder with real ports`, () => {
      assert.ok(NATIVE_CAPACITY_CASES.some((c) => c.id === id));
      assert.equal(J.custodyKindOf(id), 'stopped-holder');
      assert.ok(J.STOPPED_HOLDER_CASE_IDS.has(id));
      assert.equal(J.resolveNativeSelection({ case: id }).custody, 'stopped-holder');
      const ports = J.custodyPortsOf(id);
      assert.equal(typeof ports.first, 'function'); assert.equal(typeof ports.recover, 'function');
      const def = NATIVE_CAPACITY_CASES.find((c) => c.id === id);
      assert.equal(def.routes[0].ordinal, 4); assert.equal(def.routes[0].action, 'suppress-ack'); assert.equal(def.routes[0].edge, 'after-commit');
    });
  }
  it('aggregate is not a custody case and not a repeated-allocation executor', () => {
    assert.equal(J.custodyKindOf(WORST_SHAPE_AGGREGATE_ID), undefined);
    assert.equal(J.custodyPortsOf(WORST_SHAPE_AGGREGATE_ID), undefined);
    assert.equal(capacityRestartPortsOf('a6-worst-shape-mutation'), undefined, 'later sub-steps not implemented');
    assert.match(WORST_SHAPE_AGGREGATE_HOLD, /aggregate-obligation/);
  });
  it('an unauthorized host is refused before any session is opened (first and recover)', async () => {
    const ports = capacityRestartPortsOf('a6-worst-shape-opening');
    let opened = 0;
    const host = { target: {}, openSession: async () => { opened += 1; throw new Error('no-sql'); } };
    await assert.rejects(() => ports.first(host));
    await assert.rejects(() => ports.recover(host, { selection: { kind: 'case', id: 'a6-worst-shape-reference' }, key: 'x', namespace: 'n', sqlStateDigest: 'd', originDelta: 0 }));
    assert.equal(opened, 0);
  });
});

describe('worker A stopped shape', () => {
  it('accepts issued attempt #1 with pristine remainder', () => assert.doesNotThrow(() => assertIssuedFirstAttempt([issued, pristine, pristine])));
  it('refuses wrong retained rows', () => {
    const code = (slots) => { try { assertIssuedFirstAttempt(slots); return 'ok'; } catch (e) { return e.code; } };
    assert.equal(code([issued]), 'permit-state-not-partial');
    assert.equal(code([pristine, pristine]), 'first-slot-not-issued-attempt-one');
    assert.equal(code([{ ...issued, attempts: [att(1, 'E1', 'verified')] }, pristine]), 'first-slot-not-issued-attempt-one');
    assert.equal(code([recovered, pristine]), 'first-slot-not-issued-attempt-one');
    assert.equal(code([issued, issued]), 'remaining-slots-not-pristine');
    assert.equal(code([{ ...issued, attempts: [att(2, 'E1', 'issued')] }, pristine]), 'first-attempt-not-number-one');
  });
});

describe('worker B two-attempt judgement', () => {
  const all = (o) => Object.values(o).every((v) => v === true);
  it('exact two-attempt shape with distinct executors passes', () => assert.ok(all(twoAttemptObservations(issued, recovered, 2, 2))));
  it('same executor ids, missing second attempt, wrong max, unretired first all fail', () => {
    const same = { ...recovered, attempts: [recovered.attempts[0], { ...recovered.attempts[1], executorId: 'E1' }] };
    assert.equal(twoAttemptObservations(issued, same, 2, 2).distinctExecutorIds, false);
    const one = { ...recovered, attempts: [recovered.attempts[0]] };
    assert.equal(twoAttemptObservations(issued, one, 1, 1).selectedSlotTwoAttempts, false);
    assert.equal(twoAttemptObservations(issued, recovered, 1, 2).attemptCountEqualsMaxActual, false);
    assert.equal(twoAttemptObservations(issued, recovered, 2, 3).attemptCountEqualsMaxActual, false);
    const live = { ...recovered, attempts: [{ ...recovered.attempts[0], state: 'issued' }, recovered.attempts[1]] };
    assert.equal(twoAttemptObservations(issued, live, 2, 2).firstAttemptRetired, false);
    const swapped = { ...recovered, attempts: [{ ...recovered.attempts[0], attemptId: 'other' }, recovered.attempts[1]] };
    assert.equal(twoAttemptObservations(issued, swapped, 2, 2).originalAttemptConserved, false);
    assert.equal(twoAttemptObservations(issued, undefined, 2, 2).selectedSlotTwoAttempts, false);
  });
  it('a missing witness discriminator is HOLD, a wrong one FAIL (opening family)', () => {
    const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-worst-shape-opening');
    const full = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeCapacityCase(def, full).status, 'PASS');
    const { escapedIdRows, ...missing } = full;
    assert.equal(evaluateNativeCapacityCase(def, missing).reason, 'missing-discriminator:escapedIdRows');
    assert.equal(evaluateNativeCapacityCase(def, { ...full, distinctExecutorIds: false }).status, 'FAIL');
    const ref = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-worst-shape-reference');
    assert.ok(ref.discriminators.some((d) => d.id === 'nulCanonicalTexts'));
    assert.ok(!ref.discriminators.some((d) => d.id === 'escapedIdRows'));
  });
});

describe('aggregate worst-shape obligation', () => {
  const rc = (caseId, over = {}) => ({ caseId, status: 'PASS', observed: { syntheticRows: 0, witnessesComplete: true, ...over } });
  const four = WORST_SHAPE_FAMILY_IDS.map((id) => rc(id));
  it('PASS only with all four family receipts', () => assert.equal(evaluateWorstShapeAggregate(four).status, 'PASS'));
  it('missing receipt, failed family, synthetic row, skipped witness are not PASS', () => {
    assert.equal(evaluateWorstShapeAggregate(four.slice(0, 3)).reason, 'missing-family-receipt:a6-worst-shape-passage');
    assert.equal(evaluateWorstShapeAggregate([...four.slice(0, 3), { ...four[3], status: 'FAIL' }]).status, 'FAIL');
    assert.equal(evaluateWorstShapeAggregate([rc(WORST_SHAPE_FAMILY_IDS[0], { syntheticRows: 1 }), ...four.slice(1)]).status, 'FAIL');
    assert.equal(evaluateWorstShapeAggregate([rc(WORST_SHAPE_FAMILY_IDS[0], { witnessesComplete: false }), ...four.slice(1)]).status, 'HOLD');
    assert.equal(evaluateWorstShapeAggregate([{ ...four[0], status: 'HOLD' }, ...four.slice(1)]).status, 'HOLD');
  });
});

describe('1b mutation family (B): reuses mutation custody, capacity-specific judge', () => {
  const cap = { invocationId: 'i1', stageId: 's1', requestDigest: REV, attemptCount: 1, attempts: [att(1, 'E1', 'issued')] };
  const after = { ...cap, attemptCount: 2, status: 'applied', attempts: [att(1, 'E1', 'retired-unknown'), att(2, 'E2', 'verified')] };
  const rows = { library_budget_charge: 3 };
  const ctx = (over = {}) => ({
    checkpoint: { originDelta: 0 }, control: { query: async (q) => ({ rows: [{ ac: 2, mx: 2 }] }) }, cap, after, code: 'no-refusal', originDelta: 1, noTx: 0,
    rowsBefore: rows, rowsAfter: rows, observed: {}, ...over,
  });
  it('is registered as a stopped-holder mutation custody with ports', () => {
    assert.equal(J.custodyKindOf('a6-worst-shape-mutation'), 'stopped-holder');
    const ports = J.custodyPortsOf('a6-worst-shape-mutation');
    assert.equal(typeof ports.first, 'function');
    assert.equal(typeof ports.recover, 'function');
  });
  it('a refused recovery is not PASS (no observations => HOLD/FAIL)', async () => {
    const { mutationWorstShapeReceipt } = await import('../test-dist/fixtures/native-capacity.js');
    const r = await mutationWorstShapeReceipt(ctx({ code: 'not-eligible' }));
    assert.notEqual(r.receipt.status, 'PASS');
  });
  it('first worker origin dispatched or extra charge is FAIL/HOLD, never PASS', async () => {
    const { mutationWorstShapeReceipt } = await import('../test-dist/fixtures/native-capacity.js');
    const r1 = await mutationWorstShapeReceipt(ctx({ checkpoint: { originDelta: 1 }, code: 'not-eligible' }));
    assert.notEqual(r1.receipt.status, 'PASS');
    const r2 = await mutationWorstShapeReceipt(ctx({ rowsAfter: { library_budget_charge: 4 }, code: 'not-eligible' }));
    assert.notEqual(r2.receipt.status, 'PASS');
  });
});

describe('aggregate wiring: judgeWorstShapeAggregate consumes prior run receipts', () => {
  const SHA = 'c'.repeat(40);
  const T = { nonce: 'n1', manifestDigest: 'd1', authorizationId: 'a1' };
  const R = (caseId, over = {}, observed = {}) => ({
    caseId, proof: 'p', status: 'PASS', reason: 'ok', observed: { syntheticRows: 0, witnessesComplete: true, ...observed },
    sourceSha: SHA, targetIds: T, commands: [], startedAtMs: 0, endedAtMs: 1, sqlCounts: {}, originCounts: {}, negativeResults: {}, resourceObservations: {}, ...over,
  });
  const four = WORST_SHAPE_FAMILY_IDS.map((id) => R(id));
  const j = (xs) => J.judgeWorstShapeAggregate(xs, SHA, T);
  it('PASS with four same-identity PASS receipts', () => assert.equal(j(four).status, 'PASS'));
  it('missing one receipt or none => HOLD', () => {
    assert.deepEqual(j(four.slice(1)), { status: 'HOLD', reason: 'missing-family-receipt:a6-worst-shape-opening' });
    assert.equal(j(undefined).status, 'HOLD');
  });
  it('failed family => FAIL; synthetic row => FAIL; skipped witness => HOLD', () => {
    assert.equal(j([...four.slice(0, 2), R(WORST_SHAPE_FAMILY_IDS[2], { status: 'FAIL' }), four[3]]).status, 'FAIL');
    assert.equal(j([R(WORST_SHAPE_FAMILY_IDS[0], {}, { syntheticRows: 1 }), ...four.slice(1)]).status, 'FAIL');
    assert.equal(j([R(WORST_SHAPE_FAMILY_IDS[0], {}, { witnessesComplete: false }), ...four.slice(1)]).status, 'HOLD');
  });
  it('different source SHA or target identity => HOLD identity mismatch', () => {
    assert.equal(j([...four.slice(0, 3), R(WORST_SHAPE_FAMILY_IDS[3], { sourceSha: 'd'.repeat(40) })]).reason, 'family-receipt-identity-mismatch:a6-worst-shape-passage');
    assert.equal(j([R(WORST_SHAPE_FAMILY_IDS[0], { targetIds: { ...T, nonce: 'other' } }), ...four.slice(1)]).status, 'HOLD');
  });
  it('duplicate family receipt => HOLD', () => assert.equal(j([...four, R(WORST_SHAPE_FAMILY_IDS[1])]).reason, 'duplicate-family-receipt:a6-worst-shape-reference'));
});

describe('witness seeds and roundtrip discriminators', () => {
  const rb = (o = {}) => ({ t: { values: 2, octetsAgree: true, reencodeExact: true, escapedNulTexts: 1, ...o } });
  it('NUL witness needs an exact roundtrip, not a substring', async () => {
    const { canonicalRoundtripWitness } = await import('../test-dist/fixtures/native-capacity.js');
    assert.equal(canonicalRoundtripWitness(rb(), true), true);
    assert.equal(canonicalRoundtripWitness(rb({ reencodeExact: false }), true), false);
    assert.equal(canonicalRoundtripWitness(rb({ octetsAgree: false }), false), false);
    assert.equal(canonicalRoundtripWitness(rb({ escapedNulTexts: 0 }), true), false);
    assert.equal(canonicalRoundtripWitness(rb({ values: 0, escapedNulTexts: 0 }), false), false);
  });
  it('witness seed options are legal opaque input (quote/backslash ok, NUL only in body)', () => {
    assert.match(J.ESCAPED_CLIENT_KEY, /["\\]/);
    assert.ok(!J.ESCAPED_CLIENT_KEY.includes('\u0000'));
    assert.ok(J.REFERENCE_WITNESS_OPTIONS.entries[0].body.includes('\u0000'));
    assert.equal(J.WITNESS_OPENING_CASE, 'a6-worst-shape-opening');
  });
});

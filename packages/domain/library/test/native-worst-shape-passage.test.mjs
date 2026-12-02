// R12-08e passage family (offline, pure; NOT native).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_CAPACITY_CASES, twoAttemptObservations, capacityRestartPortsOf, passageRoutePinned, passageCanonicalWitness, passageJudge,
  PASSAGE_POLICY_SEQUENCE, PASSAGE_PERMIT_ORDINAL, PASSAGE_PERMIT_POLICY, PASSAGE_NUL_PARAGRAPH,
} from '../test-dist/fixtures/native-capacity.js';
import * as J from '../test-dist/fixtures/native-journey.js';

const ID = 'a6-worst-shape-passage';
const att = (n, exec, state) => ({ attemptNumber: n, attemptId: `at${n}`, permitId: `pm${n}`, executorId: exec, state });
const slot1 = { originalItemId: '', attemptCount: 1, attempts: [att(1, 'E1', 'issued')] };
const slot2 = { originalItemId: '', attemptCount: 2, attempts: [att(1, 'E1', 'retired-unknown'), { ...att(2, 'E2', 'verified'), confirmedRef: { documentId: 'i1', revisionId: 'a'.repeat(64), generation: 1 } }] };
const cap = { prepId: 'p1', slot: slot1, attempts: slot1.attempts, requestDigest: 'd', requestCanonical: 'c' };
const judge = (o = {}) => passageJudge({
  checkpointOriginDelta: 0, cap, after: { ...cap, prepId: 'p1', slot: slot2, attempts: slot2.attempts, status: 'verified', verifiedReceiptDigest: 'r' }, code: 'no-refusal', originDelta: 1,
  noTx: 0, rowCount: { ac: 2, mx: 2 }, chargesBefore: 3, chargesAfter: 3, recoveredId: 'p1', recoveredDigest: 'r', snap: undefined, ...o,
});

describe('passage family registration and ordinal pin', () => {
  it('registered as independent stopped-holder with ports and own budget key', () => {
    const def = NATIVE_CAPACITY_CASES.find((c) => c.id === ID);
    assert.equal(J.custodyKindOf(ID), 'stopped-holder');
    assert.ok(J.STOPPED_HOLDER_CASE_IDS.has(ID));
    const ports = J.custodyPortsOf(ID);
    assert.equal(typeof ports.first, 'function'); assert.equal(typeof ports.recover, 'function');
    assert.equal(def.routes[0].ordinal, 6); assert.equal(def.routes[0].policyName, 'library.prepare');
    assert.equal(def.routes[0].action, 'suppress-ack'); assert.equal(def.routes[0].edge, 'after-commit');
    const keys = NATIVE_CAPACITY_CASES.map((c) => c.budget.budgetKey);
    assert.equal(keys.filter((k) => k === def.budget.budgetKey).length, 1);
    assert.equal(capacityRestartPortsOf(ID), undefined);
  });
  it('ordinal 6 pinned against the exact recorded sequence (positive)', () => {
    assert.equal(PASSAGE_PERMIT_ORDINAL, 6);
    assert.ok(passageRoutePinned({ policyName: PASSAGE_PERMIT_POLICY, ordinal: 6 }, [...PASSAGE_POLICY_SEQUENCE]));
  });
  it('wrong ordinal/policy/sequence is not pinned (negative)', () => {
    const rec = [...PASSAGE_POLICY_SEQUENCE];
    assert.equal(passageRoutePinned({ policyName: 'library.prepare', ordinal: 5 }, rec), false);
    assert.equal(passageRoutePinned({ policyName: 'library.read', ordinal: 6 }, rec), false);
    assert.equal(passageRoutePinned({ policyName: 'library.prepare', ordinal: 6 }, rec.slice(0, 6)), false);
    assert.equal(passageRoutePinned({ policyName: 'library.prepare', ordinal: 6 }, [...rec.slice(0, 2), 'library.prepare', ...rec.slice(3)]), false);
  });
  it('NUL canonical witness: exact re-encode required', () => {
    const c = JSON.stringify(['x', [PASSAGE_NUL_PARAGRAPH]]);
    assert.ok(c.includes('\\u0000'));
    assert.ok(passageCanonicalWitness(c));
    assert.equal(passageCanonicalWitness(JSON.stringify(['x', ['ab']])), false);
    assert.equal(passageCanonicalWitness('[ "x", ["a\\u0000b"] ]'), false);
  });
});

describe('passage judge negatives', () => {
  it('well-formed two-attempt slot passes the slot discriminators', () => {
    const o = twoAttemptObservations(slot1, slot2, 2, 2);
    assert.ok(o.selectedSlotTwoAttempts && o.originalAttemptConserved && o.distinctExecutorIds && o.firstAttemptRetired && o.attemptCountEqualsMaxActual);
  });
  it('same executor / missing second attempt / wrong row', () => {
    assert.equal(twoAttemptObservations(slot1, { ...slot2, attempts: [slot2.attempts[0], att(2, 'E1', 'verified')] }, 2, 2).distinctExecutorIds, false);
    assert.equal(twoAttemptObservations(slot1, { ...slot2, attempts: [slot2.attempts[0]] }, 2, 2).selectedSlotTwoAttempts, false);
    assert.equal(twoAttemptObservations(slot1, slot2, 2, 3).attemptCountEqualsMaxActual, false);
  });
  it('extra charge, nonzero first-worker origin, refused recovery, missing snapshot: never PASS', () => {
    assert.equal(judge({ chargesAfter: 4 }).observed.noExtraChargeOnRecovery, false);
    assert.equal(judge({ checkpointOriginDelta: 1 }).observed.firstWorkerOriginObserved, false);
    for (const r of [judge({ chargesAfter: 4 }), judge({ checkpointOriginDelta: 1 }), judge({ code: 'not-eligible' }), judge()]) assert.notEqual(r.status, 'PASS');
    assert.equal(judge({ recoveredId: 'other' }).observed.recoveredOriginalIds, false);
  });
});

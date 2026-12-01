import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_ADOPTION_CASES, ADOPTION_CALLER_POLICY, evaluateNativeAdoptionCase, runNativeAdoptionCase,
} from '../test-dist/fixtures/native-adoption.js';

describe('native-adoption registry (offline, no connection)', () => {
  it('unique ids/budgets, bounded, >=3 discriminators incl row and origin counts', () => {
    const ids = NATIVE_ADOPTION_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_ADOPTION_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_ADOPTION_CASES) {
      assert.equal(c.proof, 'LIB-A5');
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /row/i.test(d.id)), c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) {
        assert.equal(r.policyName, ADOPTION_CALLER_POLICY);
        assert.equal(r.ordinal, 0);
        if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
      }
    }
    for (const want of ['revoke', 'cancel', 'owner-disable']) {
      assert.ok(ids.includes(`a5-${want}-before-adopt`) && ids.includes(`a5-${want}-after-adopt`), want);
    }
    assert.ok(ids.includes('a5-late-scene-failure-rollback') && ids.includes('a5-lost-ack-exact-receipt'));
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_ADOPTION_CASES.find((c) => c.id === 'a5-late-scene-failure-rollback');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeAdoptionCase(def, all).status, 'PASS');
    const { adoptionRowDeltaAfterFault, ...missing } = all; void adoptionRowDeltaAfterFault;
    assert.equal(evaluateNativeAdoptionCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeAdoptionCase(def, { ...all, rootRowDeltaAfterFault: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeAdoptionCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeAdoptionCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeAdoptionCase(NATIVE_ADOPTION_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

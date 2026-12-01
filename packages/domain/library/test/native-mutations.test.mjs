import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_MUTATION_CASES, NATIVE_MUTATION_ORDINALS, evaluateNativeMutationCase, runNativeMutationCase,
} from '../test-dist/fixtures/native-mutations.js';

describe('native-mutations registry (offline, no connection)', () => {
  it('pins the derived zero-based ordinals', () => {
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.scratch, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, settle: 4 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.reviseMember, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, parentRead: 4, settle: 5 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.compare, { capture: 0, finalRead: 1 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.seal, { bodyCheck: 0, verify: 1, commit: 2 });
  });
  it('unique ids/budgets, bounded, >=3 discriminators with an origin count', () => {
    const ids = NATIVE_MUTATION_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_MUTATION_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_MUTATION_CASES) {
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) {
        assert.ok(['library.mutation', 'library.read', 'library.seal'].includes(r.policyName));
        if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
      }
    }
    const route = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id).routes[0];
    assert.equal(route('a4-lost-permit-ack').ordinal, 3);
    assert.equal(route('a4-create-scratch-after-io-discard').ordinal, 4);
    assert.equal(route('a4-revise-member-after-io-terminal').ordinal, 5);
    assert.equal(route('a4-compare-revoke-operand-a').requiresBodyTerminal, true);
    assert.equal(route('a4-seal-after-io-discard').ordinal, 2);
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_MUTATION_CASES.find((c) => c.id === 'a4-exact-stage-replay');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS');
    const { originDeltaOnReplay, ...missing } = all; void originDeltaOnReplay;
    assert.equal(evaluateNativeMutationCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, { ...all, originDeltaOnReplay: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeMutationCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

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

import { mutationStatus, readStageData, stageDelta, stageKindOf, createMutationSeedPort } from '../test-dist/fixtures/native-mutations.js';

describe('R12-06 part a: scoped status/data readers (recording stubs, NOT native proof)', () => {
  const STAGE = '00000000-0000-4000-8000-000000000a01';
  const INV = '00000000-0000-4000-8000-000000000a02';
  it('mutationStatus filters the exact stage + invocation (no global LIMIT 2)', async () => {
    const calls = [];
    const sql = (rows) => ({ query: async (text, values) => { calls.push([text, values]); return { rows }; }, close: async () => {} });
    assert.equal(await mutationStatus(sql([]), { stageId: STAGE, invocationId: INV }), 'absent');
    assert.equal(await mutationStatus(sql([{ status: 'settled' }]), { stageId: STAGE, invocationId: INV }), 'settled');
    assert.equal(await mutationStatus(sql([{ status: 'a' }, { status: 'b' }]), { stageId: STAGE, invocationId: INV }), 'ambiguous');
    for (const [text, values] of calls) {
      assert.match(text, /stage_id = \$1::uuid AND invocation_id = \$2::uuid/);
      assert.doesNotMatch(text, /LIMIT/);
      assert.deepEqual(values, [STAGE, INV]);
    }
  });
  it('readStageData reads per-stage rows; stageDelta is a delta (seed effects excluded)', async () => {
    const mk = (fence, pending, charges, active) => ({ query: async (text) => ({ rows:
      /FROM library_stage/.test(text) ? [{ fence, state: 'open', pending_invocation_id: pending }]
        : /FROM library_mutation/.test(text) ? []
          : /FROM library_active_artifact/.test(text) ? active
            : charges.map((id) => ({ id })) }), close: async () => {} });
    const art = { artifact_id: 'A', version_id: 'V1', kind: 'scratch', revision_id: 'ab'.repeat(32), document_id: 'D', generation: '1' };
    const before = await readStageData(mk(0, null, ['c1'], [art]), STAGE, INV);
    const after = await readStageData(mk(1, INV, ['c1', 'c2'], [art, { ...art, artifact_id: 'B' }]), STAGE, INV);
    assert.equal(before.mutation, 'absent');
    assert.deepEqual(stageDelta(before, after), { fenceDelta: 1, newCharges: 1, newActiveVersions: 1, pendingChanged: true });
    await assert.rejects(readStageData({ query: async () => ({ rows: [] }), close: async () => {} }, STAGE, INV), { code: 'stage-row-count' });
  });
  it('compare/seal cases are not seeded in part a; every other case maps to one stage kind', () => {
    assert.equal(stageKindOf('a4-compare-revoke-operand-a'), null);
    assert.equal(stageKindOf('a4-seal-after-io-discard'), null);
    assert.equal(stageKindOf('a4-revise-member-after-io-terminal'), 'reviseMember');
    assert.equal(stageKindOf('a4-create-candidate-passage-evidence'), 'createCandidateWithEvidence');
    assert.equal(stageKindOf('a4-lost-permit-ack'), 'createScratch');
  });
  it('a forged target is refused before the seed port or any session is touched', async () => {
    const boom = new Proxy({}, { get() { throw new Error('touched'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, mutationSeed: boom, openSession: boom, compose: boom, originCounts: boom }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
    assert.equal(typeof createMutationSeedPort, 'function');
  });
});

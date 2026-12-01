import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  NATIVE_HISTORY_CASES, NATIVE_ORDINALS, evaluateNativeCase, runNativeHistoryCase,
} from '../test-dist/fixtures/native-history.js';

describe('native-history registry (offline, no connection)', () => {
  it('pins the TASKS ordinals', () => {
    assert.deepEqual(NATIVE_ORDINALS.firstPublic, {
      reserve: 0, verifiedReplayCheck: 1, initialCount: 2, itemCount: 3, permit: 4, readNamespace: 5, itemSettlement: 6,
    });
    assert.deepEqual(NATIVE_ORDINALS.read, { capture: 0, finalRead: 1 });
  });
  it('registers the expected unique case ids with discriminators and bounded budgets', () => {
    const ids = NATIVE_HISTORY_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ['a2-historical-asof-filter-cursor', 'a2-scope-denial-zero-origin', 'a3-opening-partial-restart',
      'a3-opening-swapped-mapping', 'a3-opening-authorization-substitution', 'a3-opening-exact-stage-replay',
      'a3-reference-partial-restart', 'a3-reference-mixed-successor-replay']) assert.ok(ids.includes(id), id);
    const budgets = NATIVE_HISTORY_CASES.map((c) => c.budget.budgetKey);
    assert.equal(new Set(budgets).size, budgets.length);
    for (const c of NATIVE_HISTORY_CASES) {
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const route of c.routes) {
        assert.ok(['library.mutation', 'library.read', 'library.prepare'].includes(route.policyName));
        if (route.action === 'suppress-ack') assert.equal(route.edge, 'after-commit');
      }
    }
    const route = (id) => NATIVE_HISTORY_CASES.find((c) => c.id === id).routes[0];
    assert.equal(route('a3-opening-lost-reserve-ack').ordinal, 0);
    assert.equal(route('a3-opening-lost-permit-ack').ordinal, 4);
    assert.equal(route('a3-opening-partial-restart').ordinal, 6);
    assert.equal(route('a2-read-revoke-before-final').ordinal, 1);
    assert.equal(route('a2-read-revoke-before-final').requiresBodyTerminal, true);
  });
  it('missing or mismatched discriminators are HOLD/FAIL, never PASS', () => {
    const def = NATIVE_HISTORY_CASES.find((c) => c.id === 'a3-opening-exact-stage-replay');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeCase(def, all).status, 'PASS');
    const { sameFence, ...missing } = all; void sameFence;
    assert.equal(evaluateNativeCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeCase(def, { ...all, originDeltaOnReplay: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('importing and running without an authorized target connects to nothing', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeHistoryCase(NATIVE_HISTORY_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

it('mixed-successor case asserts the OLD pinned view (no discarded read)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./fixtures/native-history.ts', import.meta.url), 'utf8');
  assert.ok(!/void old/.test(src) && !/readPassage\(\)\.catch/.test(src));
  assert.ok(/oldPinnedPassageMatches/.test(src) && /oldPinnedViewEqual/.test(src) && /oldPinnedBind/.test(src));
});

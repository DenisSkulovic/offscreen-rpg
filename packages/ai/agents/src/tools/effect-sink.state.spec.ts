// Specification of the effect fact of one invocation (AGT-50, AGT-51, AGT-56, AGT-57).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { EffectSinkState } from './effect-sink.state.js';
import type { EffectFact } from './invocation.types.js';

const applied: EffectFact = { kind: 'known-applied', receiptRef: 'r' };
const none: EffectFact = { kind: 'known-no-effect' };
const unresolved: EffectFact = { kind: 'unresolved', recoveryRef: 'held-1' };
function sink(isWrite: boolean, ...facts: EffectFact[]) {
  const state = new EffectSinkState(isWrite, 'turn-1:e0');
  facts.forEach(state.observe);
  return state;
}

test('AGT-50 AGT-135 an applied report is never replaced, and an unresolved one never becomes no effect', () => {
  for (const later of [none, unresolved]) {
    assert.equal(sink(true, applied, later).known(), 'applied');
  }
  assert.equal(sink(true, unresolved, none).known(), undefined);
  assert.equal(sink(true, unresolved, applied).known(), 'applied');
  assert.equal(sink(true, none, applied).known(), 'applied');
  assert.equal(sink(true, none, unresolved).known(), undefined);
});

test('AGT-51 AGT-136 a read has no effect unless reported; a write without a report has none known', () => {
  assert.equal(sink(false).known(), 'none');
  assert.equal(sink(false, unresolved).known(), undefined);
  assert.equal(sink(false, applied).known(), 'applied');
  assert.equal(sink(true).known(), undefined);
  assert.equal(sink(true, none).known(), 'none');
});

test('AGT-57 a result keeps the reported fact beside the outcome', () => {
  const outcome = { kind: 'recoverable', code: 'x' } as const;
  assert.deepEqual(sink(true, applied).result(outcome), {
    outcome,
    disposition: applied,
  });
  assert.deepEqual(sink(false).result(outcome), {
    outcome,
    disposition: { kind: 'none-observed' },
  });
});

test('AGT-56 an unknown outcome carries the reported recovery reference, else the effect key', () => {
  const reference = (...facts: EffectFact[]) =>
    sink(true, ...facts).unknown().outcome;
  assert.deepEqual(reference(unresolved), {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
  for (const facts of [[], [{ kind: 'unresolved' } as const]]) {
    assert.deepEqual(reference(...facts), {
      kind: 'unknown',
      recoveryRef: 'turn-1:e0',
    });
  }
});

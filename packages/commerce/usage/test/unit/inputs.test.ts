import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attemptClearanceInput } from '../../src/clearing/clearance.schema.js';
import {
  releaseInput,
  reserveInput,
} from '../../src/attempting/attempt.schema.js';
import { settleInput } from '../../src/settling/settlement.schema.js';

const attemptId = '00000000-0000-4000-8000-000000000001';
const settle = (outcome: unknown) =>
  settleInput.safeParse({ attemptId, outcome }).success;
const charged = (extra: Record<string, unknown> = {}) => ({
  costUsd: '0.01',
  effectId: 'effect-1',
  ...extra,
});
const measurementsOf = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`measure_${String(i)}`, i]),
  );

test('USG-47 a settlement carries at most 20 measurements', () => {
  assert.equal(settle(charged({ measurements: measurementsOf(20) })), true);
  assert.equal(settle(charged({ measurements: measurementsOf(21) })), false);
});

test('USG-47 a cost is at most 64 characters and an exact decimal', () => {
  assert.equal(settle(charged({ costUsd: `1e${'0'.repeat(62)}` })), true);
  assert.equal(settle(charged({ costUsd: `1e${'0'.repeat(63)}` })), false);
  assert.equal(settle(charged({ costUsd: 'abc' })), false);
  assert.equal(settle(charged({ costUsd: '1e' })), false);
});

test('USG-22 a settlement always states a cost', () => {
  assert.equal(settle(charged({ effectId: null })), true);
  assert.equal(settle(charged({ costUsd: undefined })), false);
  for (const kind of ['charged', 'not_charged', 'unknown']) {
    assert.equal(settle(charged({ kind })), false);
  }
});

test('USG-57 a reservation may name only the expected existing attempt', () => {
  const reserve = (extra: Record<string, unknown>) =>
    reserveInput.safeParse({
      operationId: attemptId,
      execution: 'exec-1',
      attemptKey: 'call-1',
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      amountMicrousd: 1n,
      ...extra,
    }).success;
  assert.equal(reserve({}), true);
  assert.equal(reserve({ expect: 'existing' }), true);
  assert.equal(reserve({ expect: 'new' }), false);
});

test('USG-56 a clearance read names the operation, the attempt key and the binding', () => {
  const read = (extra: Record<string, unknown>) =>
    attemptClearanceInput.safeParse({
      operationId: attemptId,
      attemptKey: 'call-1',
      binding: 'exec-1',
      ...extra,
    }).success;
  assert.equal(read({}), true);
  assert.equal(read({ binding: '' }), false);
  assert.equal(read({ attemptKey: undefined }), false);
  assert.equal(read({ extra: 1 }), false);
});

test('USG-21 a release may carry only the proof that nothing was sent', () => {
  const release = (extra: Record<string, unknown>) =>
    releaseInput.safeParse({ attemptId, execution: 'exec-1', ...extra })
      .success;
  assert.equal(release({}), true);
  assert.equal(release({ notSent: true }), true);
  assert.equal(release({ notSent: false }), false);
  assert.equal(release({ notSent: 'yes' }), false);
  assert.equal(release({ other: true }), false);
});

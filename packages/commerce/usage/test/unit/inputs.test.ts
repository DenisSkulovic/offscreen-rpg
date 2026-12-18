import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleInput } from '../../src/inputs.js';

const attemptId = '00000000-0000-4000-8000-000000000001';
const settle = (outcome: unknown) =>
  settleInput.safeParse({ attemptId, outcome }).success;
const charged = (extra: Record<string, unknown> = {}) => ({
  kind: 'charged',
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
  assert.equal(
    settle({
      kind: 'not_charged',
      effectId: null,
      measurements: measurementsOf(21),
    }),
    false,
  );
});

test('USG-47 a cost is at most 64 characters and an exact decimal', () => {
  assert.equal(settle(charged({ costUsd: `1e${'0'.repeat(62)}` })), true);
  assert.equal(settle(charged({ costUsd: `1e${'0'.repeat(63)}` })), false);
  assert.equal(settle(charged({ costUsd: 'abc' })), false);
  assert.equal(settle(charged({ costUsd: '1e' })), false);
});

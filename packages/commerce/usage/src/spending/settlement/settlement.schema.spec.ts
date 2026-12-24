// The input bounds of a settlement (USG-22, USG-47). Pure parsing: no database.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { correctInput, settleInput } from './settlement.schema.js';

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

test('USG-40 a settlement carries no prompt, provider payload or credential', () => {
  for (const extra of ['prompt', 'response', 'apiKey']) {
    assert.equal(settle(charged({ [extra]: 'text' })), false, extra);
    assert.equal(
      correctInput.safeParse({ attemptId, costUsd: '1', [extra]: 'text' })
        .success,
      false,
      extra,
    );
  }
  assert.equal(
    correctInput.safeParse({ attemptId, costUsd: '1' }).success,
    true,
  );
});

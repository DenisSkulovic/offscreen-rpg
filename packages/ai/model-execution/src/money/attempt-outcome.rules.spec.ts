// Specification: what a settlement without a reply states: the estimate at the reservation, an
// image job's stated cost, decimal USD and the text of Usage's warnings (MEX-13, MEX-18, MEX-40).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  toReservationOutcome,
  toSettlementWarning,
  toStatedOutcome,
} from './attempt-outcome.rules.js';

it('MEX-111 MEX-132 MEX-133 what nothing states costs the reservation, estimated, as exact decimal USD', () => {
  for (const [micro, costUsd] of [
    [0n, '0.000000000000'],
    [1n, '0.000001000000'],
    [40_000n, '0.040000000000'],
    [1_000_000n, '1.000000000000'],
    [12_345_678n, '12.345678000000'],
  ] as const) {
    assert.deepEqual(toReservationOutcome(micro), {
      costUsd,
      basis: 'estimated',
      effectId: null,
    });
  }
});

it('MEX-40 MEX-132 only an exact cost is a stated one, zero included', () => {
  assert.deepEqual(
    toStatedOutcome({ state: 'exact', costUsd: '0', effectId: 'r' }),
    { costUsd: '0', basis: 'reported', effectId: 'r' },
  );
  assert.equal(
    toStatedOutcome({ state: 'unresolved', effectId: 'r' }),
    undefined,
  );
  assert.equal(toStatedOutcome(undefined), undefined);
});

it('MEX-169 a warning names the attempt, every warning, the cost and the effect id', () => {
  const outcome = {
    costUsd: '0.5',
    basis: 'reported',
    effectId: 'gen-1',
  } as const;
  assert.equal(
    toSettlementWarning('a-1', outcome, ['overrun', 'effect_claimed']),
    'usage attempt a-1: overrun, effect_claimed (USD 0.5, effect gen-1)',
  );
  assert.equal(
    toSettlementWarning('a-1', { ...outcome, effectId: null }, ['overrun']),
    'usage attempt a-1: overrun (USD 0.5, effect none)',
  );
});

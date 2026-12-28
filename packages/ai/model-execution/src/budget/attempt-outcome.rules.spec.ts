// Specification: what a settlement without a reply states: the estimate at the reservation, decimal
// USD and the text of Usage's warnings (MEX-13, MEX-18, MEX-111).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toReservationOutcome } from './attempt-outcome.rules.js';

it('MEX-111 what nothing states costs the reservation, estimated, as exact decimal USD', () => {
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

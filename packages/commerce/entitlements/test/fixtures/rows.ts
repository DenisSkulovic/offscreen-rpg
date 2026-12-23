import type { ChangeRecord, State } from '../../src/feature.types.js';

/** A feature's state row, granted at version 1 unless said otherwise. */
export const stateRow = (values: Partial<State> = {}): State => ({
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  version: 1,
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...values,
});

/** The change record behind `stateRow()`. */
export const changeRow = (
  values: Partial<ChangeRecord> = {},
): ChangeRecord => ({
  id: '00000000-0000-4000-8000-000000000001',
  userId: 'user-1',
  feature: 'live_writing',
  version: 1,
  previousHeld: false,
  held: true,
  operatorId: 'operator-1',
  reason: 'closed access',
  changedAt: new Date('2026-12-01T00:00:00Z'),
  ...values,
});

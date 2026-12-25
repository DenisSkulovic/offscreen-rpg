import type { SetFeatureInput } from '../../src/feature.schema.js';
import type { ChangeRecord, State } from '../../src/feature.types.js';

export const CHANGE_ID = '00000000-0000-4000-8000-000000000001';

const MOMENT = new Date('2026-12-01T00:00:00Z');

/** An operator's first change of the feature: it grants it. */
export function makeChange(
  changes: Partial<SetFeatureInput> = {},
): SetFeatureInput {
  return {
    changeId: CHANGE_ID,
    userId: 'user-1',
    feature: 'live_writing',
    held: true,
    expectedVersion: null,
    operator: 'operator-1',
    reason: 'closed access',
    ...changes,
  };
}

/** The feature's state after `makeChange()`. */
export function makeState(changes: Partial<State> = {}): State {
  return {
    userId: 'user-1',
    feature: 'live_writing',
    held: true,
    version: 1,
    updatedAt: MOMENT,
    ...changes,
  };
}

/** The record of `makeChange()`. */
export function makeRecord(changes: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: CHANGE_ID,
    userId: 'user-1',
    feature: 'live_writing',
    version: 1,
    previousHeld: false,
    held: true,
    operatorId: 'operator-1',
    reason: 'closed access',
    changedAt: MOMENT,
    ...changes,
  };
}

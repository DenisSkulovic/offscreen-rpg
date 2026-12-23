import type { Change } from './feature.schema.js';
import {
  FEATURES,
  type ChangeRecord,
  type Denied,
  type Feature,
  type State,
} from './feature.types.js';

export const denied = <R extends string>(reason: R): Denied<R> => ({
  status: 'denied',
  reason,
});

/** ENT-2: the last change decides; a feature never changed follows the catalog. */
export const isHeld = (name: Feature, state: State | null): boolean =>
  state?.held ?? FEATURES[name].heldByDefault;

/** ENT-7: whether a recorded change is this same change, repeated. */
export const isSameChange = (
  recorded: ChangeRecord,
  change: Change,
  version: number,
): boolean =>
  recorded.userId === change.userId &&
  recorded.feature === change.feature &&
  recorded.version === version &&
  recorded.held === change.held &&
  recorded.operatorId === change.operator &&
  recorded.reason === change.reason;

import { isHeld } from './feature.rules.js';
import type {
  ChangeRecord,
  Feature,
  FeatureKind,
  State,
} from './feature.types.js';
import { FEATURES } from './feature.types.js';

export interface FeatureView {
  readonly feature: Feature;
  readonly kind: FeatureKind;
  readonly held: boolean;
  readonly source: 'default' | 'operator';
  readonly version: number | undefined;
  readonly lastChange:
    | {
        readonly operator: string;
        readonly reason: string;
        readonly at: Date;
      }
    | undefined;
}

/** A feature's state with the change that made it. */
export interface ChangedFeature {
  readonly state: State;
  readonly change: ChangeRecord;
}

export function toFeatureView(
  name: Feature,
  changed: ChangedFeature | undefined,
): FeatureView {
  const feature = {
    feature: name,
    kind: FEATURES[name].kind,
    held: isHeld(name, changed?.state),
  };
  if (changed === undefined) {
    return {
      ...feature,
      source: 'default',
      version: undefined,
      lastChange: undefined,
    };
  }
  const { state, change } = changed;
  return {
    ...feature,
    source: 'operator',
    version: state.version,
    lastChange: {
      operator: change.operatorId,
      reason: change.reason,
      at: change.changedAt,
    },
  };
}

import { isHeld } from './feature.rules.js';
import {
  FEATURES,
  type ChangeRecord,
  type Feature,
  type FeatureView,
  type State,
} from './feature.types.js';

/** ENT-10: one catalog feature of an account, with where its state comes from. */
export function toFeatureView(
  name: Feature,
  row: { readonly state: State; readonly change: ChangeRecord } | undefined,
): FeatureView {
  return {
    feature: name,
    kind: FEATURES[name].kind,
    held: isHeld(name, row?.state ?? null),
    source: row === undefined ? 'default' : 'operator',
    version: row?.state.version ?? null,
    lastChange:
      row === undefined
        ? null
        : {
            operator: row.change.operatorId,
            reason: row.change.reason,
            at: row.change.changedAt.toISOString(),
          },
  };
}

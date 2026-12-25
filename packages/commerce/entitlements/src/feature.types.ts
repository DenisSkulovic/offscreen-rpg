import type {
  entitlementChange,
  entitlementFeature,
} from './db/tables/index.js';

export type Feature = (typeof FEATURE_NAMES)[number];
export type FeatureKind = (typeof FEATURES)[Feature]['kind'];

export type State = typeof entitlementFeature.$inferSelect;
export type ChangeRecord = typeof entitlementChange.$inferSelect;

export interface FeatureRefusal<
  Code extends string = 'feature_not_held' | 'invalid_input',
> {
  readonly kind: 'refused';
  readonly code: Code;
}

export const FEATURE_NAMES = ['live_writing'] as const;

/** A feature is added only together with a consumer that checks it (ENT-1). */
export const FEATURES = {
  live_writing: { kind: 'boolean', heldByDefault: false },
} as const satisfies Record<Feature, unknown>;

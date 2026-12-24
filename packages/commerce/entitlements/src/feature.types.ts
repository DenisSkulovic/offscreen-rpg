import type {
  entitlementChange,
  entitlementFeature,
} from './db/tables/entitlements.table.js';

/* The feature catalog (ENT-1). A feature is added here only with a consumer that checks it. */

export const FEATURE_NAMES = ['live_writing'] as const;
export type Feature = (typeof FEATURE_NAMES)[number];

export const FEATURES = {
  /** Granted by an operator. No step asks for it today, and it is no permission to spend. */
  live_writing: { kind: 'boolean', heldByDefault: false },
} as const satisfies Record<Feature, unknown>;

export type FeatureKind = (typeof FEATURES)[Feature]['kind'];

export type State = typeof entitlementFeature.$inferSelect;
export type ChangeRecord = typeof entitlementChange.$inferSelect;

export interface Denied<R extends string> {
  readonly status: 'denied';
  readonly reason: R;
}

export type FeatureCheck =
  { readonly status: 'held' } | Denied<'feature_not_held' | 'invalid_input'>;

export interface FeatureView {
  readonly feature: Feature;
  readonly kind: FeatureKind;
  readonly held: boolean;
  readonly source: 'default' | 'operator';
  readonly version: number | null;
  readonly lastChange: {
    readonly operator: string;
    readonly reason: string;
    readonly at: string;
  } | null;
}

export type FeaturesRead =
  | { readonly status: 'features'; readonly features: readonly FeatureView[] }
  | Denied<'invalid_input'>;

export type SetFeatureResult =
  | { readonly status: 'updated' | 'existing'; readonly version: number }
  | { readonly status: 'conflict' }
  | Denied<'version_mismatch' | 'invalid_input'>;

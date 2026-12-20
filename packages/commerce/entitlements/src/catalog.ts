/* The feature catalog (ENT-1). A feature is added here only with a consumer that checks it. */

export const FEATURE_NAMES = ['live_writing'] as const;
export type Feature = (typeof FEATURE_NAMES)[number];

export const FEATURES = {
  /** Writing with real models; granted by an operator. */
  live_writing: { kind: 'boolean', heldByDefault: false },
} as const satisfies Record<Feature, unknown>;

export type FeatureKind = (typeof FEATURES)[Feature]['kind'];

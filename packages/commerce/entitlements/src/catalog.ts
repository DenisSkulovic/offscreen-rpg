/* The feature catalog (ENT-1). A feature is added here only with a consumer that checks it. */

/** Policy: the default `daily_steps` limit, provisional until measured against real sessions. */
export const DEFAULT_DAILY_STEPS = 200;

export const FEATURES = {
  /** Writing with real models; granted by an operator. */
  live_writing: { kind: 'boolean', heldByDefault: false, defaultLimit: null },
  /** Storyteller steps started per Usage day: the account's live operations (ENT-4). */
  daily_steps: {
    kind: 'daily',
    heldByDefault: true,
    defaultLimit: DEFAULT_DAILY_STEPS,
  },
} as const;

export type Feature = keyof typeof FEATURES;
export type FeatureKind = (typeof FEATURES)[Feature]['kind'];

export const FEATURE_NAMES = Object.keys(FEATURES) as Feature[];

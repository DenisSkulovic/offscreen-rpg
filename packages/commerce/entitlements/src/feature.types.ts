export interface FeatureLookup {
  readonly userId: string;
  readonly feature: string;
}

export interface FeatureRefusal {
  readonly kind: 'refused';
  readonly code: 'invalid_input';
}

/** A feature is added only together with a consumer that checks it (ENT-38). */
export const FEATURES: readonly string[] = [];

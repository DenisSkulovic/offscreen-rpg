import type { FeatureLookup, FeatureRefusal } from './feature.types.js';

/** Whether an account holds a feature. */
export class FeatureService {
  /** No refusal means yes. The catalog is empty, so every name is one it does not hold (ENT-22, ENT-38). */
  async checkFeature(
    _lookup: FeatureLookup,
  ): Promise<FeatureRefusal | undefined> {
    return await Promise.resolve({ kind: 'refused', code: 'invalid_input' });
  }
}

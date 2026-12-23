import type { Executor } from '@offscreen/db';
import { FEATURE_NAMES } from './feature.types.js';
import { toFeatureView } from './feature-view.mapper.js';
import type { FeatureRepository } from './feature.repository.js';
import { denied, isHeld } from './feature.rules.js';
import { accountSchema, lookupSchema } from './feature.schema.js';
import type { FeatureCheck, FeaturesRead } from './feature.types.js';

/**
 * Whether an account holds a feature (ENT-2, ENT-10). Every read runs on the caller's
 * executor and no database error is caught, so an unreadable state fails the caller's
 * transaction instead of answering from a default (ENT-14).
 */
export class FeatureReadService {
  constructor(private readonly features: FeatureRepository) {}

  /** ENT-2: whether the account holds the feature. */
  async checkFeature(
    db: Executor,
    input: { readonly userId: string; readonly feature: string },
  ): Promise<FeatureCheck> {
    const parsed = lookupSchema.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { userId, feature } = parsed.data;
    const state = await this.features.findState(db, userId, feature);
    return isHeld(feature, state)
      ? { status: 'held' }
      : denied('feature_not_held');
  }

  /** ENT-10: every catalog feature of one account. */
  async readFeatures(
    db: Executor,
    input: { readonly userId: string },
  ): Promise<FeaturesRead> {
    const parsed = accountSchema.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const rows = await this.features.listWithLastChange(db, parsed.data.userId);
    const byFeature = new Map(rows.map((row) => [row.state.feature, row]));
    return {
      status: 'features',
      features: FEATURE_NAMES.map((name) =>
        toFeatureView(name, byFeature.get(name)),
      ),
    };
  }
}

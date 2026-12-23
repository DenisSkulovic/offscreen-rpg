import type { Executor, Tx } from '@offscreen/db';
import { toFeatureView } from './feature-view.mapper.js';
import type { FeatureRepository } from './feature.repository.js';
import { denied, isHeld, isSameChange } from './feature.rules.js';
import {
  accountSchema,
  changeSchema,
  lookupSchema,
  type Change,
  type SetFeatureInput,
} from './feature.schema.js';
import {
  FEATURE_NAMES,
  FEATURES,
  type FeatureCheck,
  type FeaturesRead,
  type SetFeatureResult,
  type State,
} from './feature.types.js';

/** Thrown inside the savepoint to undo the state move when the change identity is taken. */
class ChangeIdTaken extends Error {}

/**
 * Which features an account holds, and operators' changes to them (ENT-2, ENT-6, ENT-7,
 * ENT-9, ENT-10, ENT-12, ENT-16). Every read runs on the caller's executor and no database
 * error is caught, so an unreadable state fails the caller's transaction instead of
 * answering from a default (ENT-14).
 */
export class FeatureService {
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

  /**
   * ENT-6, ENT-7, ENT-9: records one operator's change. A change identity already recorded
   * answers for itself, also when a concurrent call recorded it while this one ran; otherwise
   * a stale version changes nothing.
   */
  async setFeature(tx: Tx, input: SetFeatureInput): Promise<SetFeatureResult> {
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const change = parsed.data;
    const version = (change.expectedVersion ?? 0) + 1;
    const earlier = await this.answerRecorded(tx, change, version);
    if (earlier !== null) {
      return earlier;
    }
    const outcome = await this.moveAndRecord(tx, change, version);
    if (outcome === 'updated') {
      return { status: 'updated', version };
    }
    return (
      (await this.answerRecorded(tx, change, version)) ??
      (outcome === 'taken'
        ? { status: 'conflict' }
        : denied('version_mismatch'))
    );
  }

  /** ENT-7: the answer for a change identity already recorded, if it is. */
  private async answerRecorded(
    tx: Tx,
    change: Change,
    version: number,
  ): Promise<SetFeatureResult | null> {
    const recorded = await this.features.findChange(tx, change.changeId);
    if (recorded === null) {
      return null;
    }
    return isSameChange(recorded, change, version)
      ? { status: 'existing', version }
      : { status: 'conflict' };
  }

  /**
   * Moves the state and records the change together, in a savepoint, so a change identity
   * taken by a concurrent call leaves no state moved without its record.
   */
  private async moveAndRecord(
    tx: Tx,
    change: Change,
    version: number,
  ): Promise<'updated' | 'mismatch' | 'taken'> {
    try {
      return await tx.transaction(async (savepoint) => {
        const moved = await this.moveState(savepoint, change, version);
        if (moved === 'mismatch') {
          return 'mismatch';
        }
        await this.recordChange(savepoint, change, version, moved.previous);
        return 'updated';
      });
    } catch (error) {
      if (error instanceof ChangeIdTaken) {
        return 'taken';
      }
      throw error;
    }
  }

  /**
   * ENT-6, ENT-16: moves the state from the named version to `version`. Returns the state it
   * replaced (none for a first change), or `mismatch` when the named version is not current;
   * the row lock makes concurrent changes of one version wait and then refuse.
   */
  private async moveState(
    tx: Tx,
    change: Change,
    version: number,
  ): Promise<{ readonly previous: State | null } | 'mismatch'> {
    if (change.expectedVersion === null) {
      const first = await this.features.insertFirstState(tx, change, version);
      return first ? { previous: null } : 'mismatch';
    }
    const current = await this.features.lockState(tx, change);
    if (current?.version !== change.expectedVersion) {
      return 'mismatch';
    }
    await this.features.updateState(tx, change, version);
    return { previous: current };
  }

  /** ENT-12, ENT-13: a first change records the default it replaced. */
  private async recordChange(
    tx: Tx,
    change: Change,
    version: number,
    previous: State | null,
  ): Promise<void> {
    const added = await this.features.insertChange(
      tx,
      change,
      version,
      previous?.held ?? FEATURES[change.feature].heldByDefault,
    );
    if (!added) {
      throw new ChangeIdTaken();
    }
  }
}

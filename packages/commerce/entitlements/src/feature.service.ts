import type { Executor, Tx } from '@offscreen/db';

import type { FeatureView } from './feature-view.mapper.js';
import { toFeatureView } from './feature-view.mapper.js';
import { ChangeIdTakenError } from './feature.errors.js';
import type { FeatureRepository } from './feature.repository.js';
import {
  calculateVersion,
  isHeld,
  isSameChange,
  toRefusal,
} from './feature.rules.js';
import type { Change, SetFeatureInput } from './feature.schema.js';
import { accountSchema, changeSchema, lookupSchema } from './feature.schema.js';
import type { FeatureRefusal, State } from './feature.types.js';
import { FEATURE_NAMES } from './feature.types.js';

export interface FeatureLookup {
  readonly userId: string;
  readonly feature: string;
}

export type FeaturesRead =
  | { readonly kind: 'features'; readonly features: readonly FeatureView[] }
  | FeatureRefusal<'invalid_input'>;

export type SetFeatureResult =
  | { readonly kind: 'updated' | 'existing'; readonly version: number }
  | { readonly kind: 'conflict' }
  | FeatureRefusal<'version_mismatch' | 'invalid_input'>;

type StateMove =
  | { readonly kind: 'moved'; readonly previous: State | undefined }
  | FeatureRefusal<'version_mismatch'>;

/**
 * Which features an account holds, and operators' changes to them. Every call runs on the
 * caller's database or transaction and catches no database error, so a state that cannot be
 * read is never answered from a default (ENT-14).
 */
export class FeatureService {
  constructor(private readonly features: FeatureRepository) {}

  async checkFeature(
    db: Executor,
    input: FeatureLookup,
  ): Promise<FeatureRefusal | undefined> {
    const lookup = lookupSchema.safeParse(input);
    if (!lookup.success) {
      return toRefusal('invalid_input');
    }
    const state = await this.features.findState(db, lookup.data);
    return isHeld(lookup.data.feature, state)
      ? undefined
      : toRefusal('feature_not_held');
  }

  async readFeatures(
    db: Executor,
    input: { readonly userId: string },
  ): Promise<FeaturesRead> {
    const account = accountSchema.safeParse(input);
    if (!account.success) {
      return toRefusal('invalid_input');
    }
    const changed = await this.features.listChangedFeatures(
      db,
      account.data.userId,
    );
    const features = FEATURE_NAMES.map((name) =>
      toFeatureView(
        name,
        changed.find(({ state }) => state.feature === name),
      ),
    );
    return { kind: 'features', features };
  }

  async setFeature(tx: Tx, input: SetFeatureInput): Promise<SetFeatureResult> {
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) {
      return toRefusal('invalid_input');
    }
    const change = parsed.data;
    const repeated = await this.findRepeatAnswer(tx, change);
    if (repeated !== undefined) {
      return repeated;
    }
    const result = await this.moveAndRecord(tx, change);
    if (result.kind === 'updated') {
      return result;
    }
    // A concurrent call may have recorded this change identity while this one waited (ENT-28).
    return (await this.findRepeatAnswer(tx, change)) ?? result;
  }

  /** The answer for a change identity that is already recorded (ENT-7, ENT-27). */
  private async findRepeatAnswer(
    tx: Tx,
    change: Change,
  ): Promise<SetFeatureResult | undefined> {
    const record = await this.features.findChange(tx, change.changeId);
    if (record === undefined) {
      return undefined;
    }
    return isSameChange(record, change)
      ? { kind: 'existing', version: record.version }
      : { kind: 'conflict' };
  }

  /** In a savepoint, so that a taken change identity leaves no state without its record (ENT-12). */
  private async moveAndRecord(
    tx: Tx,
    change: Change,
  ): Promise<SetFeatureResult> {
    try {
      return await tx.transaction(async (savepoint) => {
        const move = await this.moveState(savepoint, change);
        if (move.kind === 'refused') {
          return move;
        }
        return await this.recordChange(savepoint, change, move.previous);
      });
    } catch (error) {
      if (error instanceof ChangeIdTakenError) {
        return { kind: 'conflict' };
      }
      throw error;
    }
  }

  /** The row lock makes concurrent changes of one version wait, and then refuses them (ENT-16). */
  private async moveState(tx: Tx, change: Change): Promise<StateMove> {
    if (change.expectedVersion === null) {
      const isFirst = await this.features.insertFirstState(tx, change);
      return isFirst
        ? { kind: 'moved', previous: undefined }
        : toRefusal('version_mismatch');
    }
    const current = await this.features.lockState(tx, change);
    if (current?.version !== change.expectedVersion) {
      return toRefusal('version_mismatch');
    }
    await this.features.updateState(tx, change, calculateVersion(change));
    return { kind: 'moved', previous: current };
  }

  private async recordChange(
    tx: Tx,
    change: Change,
    previous: State | undefined,
  ): Promise<SetFeatureResult> {
    const version = calculateVersion(change);
    const isRecorded = await this.features.insertChange(tx, change, {
      version,
      previousHeld: isHeld(change.feature, previous),
    });
    if (!isRecorded) {
      throw new ChangeIdTakenError();
    }
    return { kind: 'updated', version };
  }
}

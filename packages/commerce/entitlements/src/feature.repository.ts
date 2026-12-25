import type { Executor, Tx } from '@offscreen/db';
import type { SQL } from 'drizzle-orm';
import { and, eq, sql } from 'drizzle-orm';

import { entitlementChange, entitlementFeature } from './db/tables/index.js';
import type { ChangedFeature } from './feature-view.mapper.js';
import type { Change } from './feature.schema.js';
import type { ChangeRecord, Feature, State } from './feature.types.js';

export interface FeatureKey {
  readonly userId: string;
  readonly feature: Feature;
}

/** The rows of both Entitlements tables. */
export class FeatureRepository {
  async findState(db: Executor, key: FeatureKey): Promise<State | undefined> {
    const [state] = await db
      .select()
      .from(entitlementFeature)
      .where(this.matchFeature(key));
    return state;
  }

  /** Every changed feature of the account, each with its last change. */
  async listChangedFeatures(
    db: Executor,
    userId: string,
  ): Promise<readonly ChangedFeature[]> {
    return await db
      .select({ state: entitlementFeature, change: entitlementChange })
      .from(entitlementFeature)
      .innerJoin(
        entitlementChange,
        and(
          eq(entitlementChange.userId, entitlementFeature.userId),
          eq(entitlementChange.feature, entitlementFeature.feature),
          eq(entitlementChange.version, entitlementFeature.version),
        ),
      )
      .where(eq(entitlementFeature.userId, userId));
  }

  /** Serializes the changes to one account's feature (ENT-16). */
  async lockState(tx: Tx, key: FeatureKey): Promise<State | undefined> {
    const [state] = await tx
      .select()
      .from(entitlementFeature)
      .where(this.matchFeature(key))
      .for('update');
    return state;
  }

  /** Returns false when the feature already has a state. */
  async insertFirstState(tx: Tx, change: Change): Promise<boolean> {
    const inserted = await tx
      .insert(entitlementFeature)
      .values({
        userId: change.userId,
        feature: change.feature,
        held: change.held,
        version: 1,
      })
      .onConflictDoNothing()
      .returning({ version: entitlementFeature.version });
    return inserted.length === 1;
  }

  async updateState(tx: Tx, change: Change, version: number): Promise<void> {
    await tx
      .update(entitlementFeature)
      .set({ held: change.held, version, updatedAt: sql`now()` })
      .where(this.matchFeature(change));
  }

  async findChange(
    tx: Tx,
    changeId: string,
  ): Promise<ChangeRecord | undefined> {
    const [record] = await tx
      .select()
      .from(entitlementChange)
      .where(eq(entitlementChange.id, changeId));
    return record;
  }

  /** Returns false when the change identity is taken. */
  async insertChange(
    tx: Tx,
    change: Change,
    result: Pick<ChangeRecord, 'version' | 'previousHeld'>,
  ): Promise<boolean> {
    const inserted = await tx
      .insert(entitlementChange)
      .values({
        id: change.changeId,
        userId: change.userId,
        feature: change.feature,
        version: result.version,
        previousHeld: result.previousHeld,
        held: change.held,
        operatorId: change.operator,
        reason: change.reason,
      })
      .onConflictDoNothing({ target: entitlementChange.id })
      .returning({ id: entitlementChange.id });
    return inserted.length === 1;
  }

  private matchFeature({ userId, feature }: FeatureKey): SQL | undefined {
    return and(
      eq(entitlementFeature.userId, userId),
      eq(entitlementFeature.feature, feature),
    );
  }
}

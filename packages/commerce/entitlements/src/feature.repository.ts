import { and, eq, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  entitlementChange,
  entitlementFeature,
} from './db/tables/entitlements.table.js';
import type { Change } from './feature.schema.js';
import type { ChangeRecord, Feature, State } from './feature.types.js';

export class FeatureRepository {
  async findState(
    db: Executor,
    userId: string,
    name: Feature,
  ): Promise<State | null> {
    const [row] = await db
      .select()
      .from(entitlementFeature)
      .where(this.matchFeature(userId, name));
    return row ?? null;
  }

  /** Every changed feature of the account, each with its last change. */
  listWithLastChange(db: Executor, userId: string) {
    return db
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

  async lockState(tx: Tx, change: Change): Promise<State | null> {
    const [row] = await tx
      .select()
      .from(entitlementFeature)
      .where(this.matchFeature(change.userId, change.feature))
      .for('update');
    return row ?? null;
  }

  /** False when the feature already has a state. */
  async insertFirstState(
    tx: Tx,
    change: Change,
    version: number,
  ): Promise<boolean> {
    const inserted = await tx
      .insert(entitlementFeature)
      .values({
        userId: change.userId,
        feature: change.feature,
        held: change.held,
        version,
      })
      .onConflictDoNothing()
      .returning({ version: entitlementFeature.version });
    return inserted.length > 0;
  }

  async updateState(tx: Tx, change: Change, version: number): Promise<void> {
    await tx
      .update(entitlementFeature)
      .set({ held: change.held, version, updatedAt: sql`now()` })
      .where(this.matchFeature(change.userId, change.feature));
  }

  async findChange(tx: Tx, changeId: string): Promise<ChangeRecord | null> {
    const [row] = await tx
      .select()
      .from(entitlementChange)
      .where(eq(entitlementChange.id, changeId));
    return row ?? null;
  }

  /** ENT-12, ENT-13: records are only added. False when the change identity is taken. */
  async insertChange(
    tx: Tx,
    change: Change,
    version: number,
    previousHeld: boolean,
  ): Promise<boolean> {
    const inserted = await tx
      .insert(entitlementChange)
      .values({
        id: change.changeId,
        userId: change.userId,
        feature: change.feature,
        version,
        previousHeld,
        held: change.held,
        operatorId: change.operator,
        reason: change.reason,
      })
      .onConflictDoNothing({ target: entitlementChange.id })
      .returning({ id: entitlementChange.id });
    return inserted.length === 1;
  }

  private matchFeature(userId: string, name: Feature) {
    return and(
      eq(entitlementFeature.userId, userId),
      eq(entitlementFeature.feature, name),
    );
  }
}

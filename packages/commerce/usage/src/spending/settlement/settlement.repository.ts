import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { AttemptRow } from '../attempts/attempt.repository.js';
import { iso } from '../../db/instant-text.mapper.js';
import { usageAttempt, usageSettlement } from '../../db/tables/index.js';
import type { BookedCost, Corrected } from './settlement.rules.js';
import type { Outcome } from './settlement.schema.js';
import type { CostBasis } from '../../db/tables/column.table.js';

/** An estimated attempt whose provider record is to be read. */
export interface DueReconciliation {
  readonly attemptId: string;
  readonly effectId: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly host: string | null;
  readonly amountMicrousd: bigint;
  readonly endedAt: string;
}

/** The identity a provider named for an attempt's effect. */
interface NamedEffect {
  readonly attemptId: string;
  readonly effectId: string;
}

/** One line of an attempt's settlement record: the cost and what it moved. */
interface Entry {
  readonly seq: number;
  readonly deltaMicrousd: bigint;
  readonly effectId: string | null;
  readonly costUsd: string;
  readonly basis: CostBasis;
  readonly measurements?: Outcome['measurements'];
  readonly priceList?: Outcome['priceList'];
}

/** The class of the locks that a transaction holds on an identity that it may record (USG-312). */
const EFFECT_LOCK_CLASS = 714_092_635;

/**
 * What the outcome of a provider call reads and writes on its attempt and its settlement record,
 * and which estimates wait for their provider's record.
 */
export class SettlementRepository {
  /**
   * Whether another attempt of the same provider already holds this effect identity (USG-26), or
   * another transaction may be recording it now, which is not waited for (USG-312). Otherwise no
   * other transaction records it before this one ends.
   */
  async isEffectClaimed(
    tx: Tx,
    attempt: Pick<AttemptRow, 'id' | 'provider' | 'effectId'>,
    effectId: string,
  ): Promise<boolean> {
    // Before the read: a statement sees only what was committed when it began.
    if (
      attempt.effectId !== effectId &&
      !(await this.tryEffectLock(tx, attempt.provider, effectId))
    ) {
      return true;
    }
    const [claimed] = await tx
      .select({ id: usageAttempt.id })
      .from(usageAttempt)
      .where(
        and(
          eq(usageAttempt.provider, attempt.provider),
          eq(usageAttempt.effectId, effectId),
          ne(usageAttempt.id, attempt.id),
        ),
      );
    return claimed !== undefined;
  }

  /** Appends what moved an attempt's money to its settlement record (USG-40, USG-244). */
  async appendEntry(tx: Tx, attemptId: string, entry: Entry): Promise<void> {
    await tx.insert(usageSettlement).values({
      id: randomUUID(),
      attemptId,
      reporter: 'runtime',
      ...entry,
      measurements: entry.measurements ?? null,
      priceList: entry.priceList ?? null,
    });
  }

  async markSettled(
    tx: Tx,
    attemptId: string,
    booked: BookedCost,
  ): Promise<void> {
    const { outcome, effectId, costUsd, costMicrousd, costBasis } = booked;
    await tx
      .update(usageAttempt)
      .set({
        state: 'settled',
        effectId,
        costUsd,
        costMicrousd,
        measurements: outcome.measurements ?? null,
        costBasis,
        reconcileAfter: booked.readAgain ? sql`now()` : null,
        endedAt: sql`now()`,
      })
      .where(eq(usageAttempt.id, attemptId));
  }

  async markCorrected(
    tx: Tx,
    attemptId: string,
    corrected: Corrected,
  ): Promise<void> {
    const { effectId, costUsd, costMicrousd, measurements } = corrected;
    await tx
      .update(usageAttempt)
      .set({
        effectId,
        costUsd,
        costMicrousd,
        costBasis: 'reported',
        reconcileAfter: null,
        ...(measurements && { measurements }),
      })
      .where(eq(usageAttempt.id, attemptId));
  }

  async recordEffectId(
    tx: Tx,
    { attemptId, effectId }: NamedEffect,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ effectId })
      .where(eq(usageAttempt.id, attemptId));
  }

  /** The identity an estimate learned: its provider record is now read for it (USG-68, USG-164). */
  async learnEffectId(
    tx: Tx,
    { attemptId, effectId }: NamedEffect,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ effectId, reconcileAfter: sql`now()` })
      .where(eq(usageAttempt.id, attemptId));
  }

  /** The due reads of one provider that nobody holds, the longest due first (USG-73, USG-314). */
  async listDue(
    tx: Tx,
    provider: string,
    limit: number,
  ): Promise<readonly DueReconciliation[]> {
    // Serializes the claims of one read: another claim skips it, and does not wait for a settlement.
    return await tx
      .select({
        attemptId: usageAttempt.id,
        // Only an attempt with an identity has a read due (USG-68).
        effectId: sql<string>`${usageAttempt.effectId}`,
        source: usageAttempt.source,
        provider: usageAttempt.provider,
        item: usageAttempt.item,
        host: usageAttempt.host,
        amountMicrousd: usageAttempt.amountMicrousd,
        endedAt: sql<string>`${iso(sql`${usageAttempt.endedAt}`)}`,
      })
      .from(usageAttempt)
      .where(
        and(
          eq(usageAttempt.provider, provider),
          lte(usageAttempt.reconcileAfter, sql`now()`),
        ),
      )
      .orderBy(asc(usageAttempt.reconcileAfter), asc(usageAttempt.id))
      .limit(limit)
      .for('update', { skipLocked: true });
  }

  /** Moves claimed reads ahead by the claim's length (USG-173). */
  async postponeClaimed(
    tx: Tx,
    attemptIds: readonly string[],
    claimSeconds: number,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({
        reconcileAfter: sql`now() + make_interval(secs => ${claimSeconds})`,
      })
      .where(inArray(usageAttempt.id, [...attemptIds]));
  }

  async setNextRead(
    tx: Tx,
    {
      attemptId,
      readAfter,
    }: { readonly attemptId: string; readonly readAfter: string | null },
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ reconcileAfter: readAfter })
      .where(eq(usageAttempt.id, attemptId));
  }

  /** Takes the lock of the identity until the transaction ends, unless another holds it. */
  private async tryEffectLock(
    tx: Tx,
    provider: string,
    effectId: string,
  ): Promise<boolean> {
    // Serializes the recordings of one identity: the unique key alone would make the second wait for
    // the first, which may wait for it in turn.
    const { rows } = await tx.execute<{ readonly taken: boolean }>(sql`
      SELECT
        pg_try_advisory_xact_lock(
          ${EFFECT_LOCK_CLASS},
          hashtext (${JSON.stringify([provider, effectId])})
        ) AS taken
    `);
    return rows[0]?.taken === true;
  }
}

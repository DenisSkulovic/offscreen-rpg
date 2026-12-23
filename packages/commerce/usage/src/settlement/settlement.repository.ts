import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { AttemptRow } from '../attempts/attempt.repository.js';
import { iso } from '../db/instant-text.mapper.js';
import { usageAttempt, usageSettlement } from '../db/tables/index.js';
import {
  readCostBasis,
  readCostUsd,
  type Corrected,
  type SettlementDecision,
} from './settlement.rules.js';
import type { Outcome } from './settlement.schema.js';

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

/**
 * What the outcome of a provider call reads and writes on its attempt and its settlement record,
 * and which estimates wait for their provider's record.
 */
export class SettlementRepository {
  /** USG-26: whether another attempt of the same provider already holds this effect identity. */
  async isEffectClaimed(
    tx: Tx,
    attempt: AttemptRow,
    effectId: string,
  ): Promise<boolean> {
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

  /** Appends what moved an attempt's money to its settlement record (USG-39, USG-40). */
  async appendEntry(
    tx: Tx,
    attemptId: string,
    outcome: Outcome,
    entry: { readonly seq: number; readonly deltaMicrousd: bigint },
  ): Promise<void> {
    await tx.insert(usageSettlement).values({
      id: randomUUID(),
      attemptId,
      reporter: 'runtime',
      ...entry,
      effectId: outcome.effectId,
      costUsd: readCostUsd(outcome),
      basis: readCostBasis(outcome),
      measurements: outcome.measurements ?? null,
      priceList: outcome.priceList ?? null,
    });
  }

  async markSettled(
    tx: Tx,
    attemptId: string,
    booked: Extract<SettlementDecision, { kind: 'booked' }>,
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
    const { outcome, effectId, costUsd, costMicrousd } = corrected;
    await tx
      .update(usageAttempt)
      .set({
        effectId,
        costUsd,
        costMicrousd,
        costBasis: 'reported',
        reconcileAfter: null,
        ...(outcome.measurements && { measurements: outcome.measurements }),
      })
      .where(eq(usageAttempt.id, attemptId));
  }

  async recordEffectId(
    tx: Tx,
    attemptId: string,
    effectId: string,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ effectId })
      .where(eq(usageAttempt.id, attemptId));
  }

  /** The identity an estimate learned: its provider record is now read for it. */
  async learnEffectId(
    tx: Tx,
    attemptId: string,
    effectId: string,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ effectId, reconcileAfter: sql`now()` })
      .where(eq(usageAttempt.id, attemptId));
  }

  /** The due reads of one provider, the longest due first. */
  findDue(
    tx: Tx,
    provider: string,
    limit: number,
  ): Promise<DueReconciliation[]> {
    return tx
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
      .limit(limit);
  }

  /** Moves claimed reads ahead by the claim's length. */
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
    attemptId: string,
    readAfter: string | null,
  ): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ reconcileAfter: readAfter })
      .where(eq(usageAttempt.id, attemptId));
  }
}

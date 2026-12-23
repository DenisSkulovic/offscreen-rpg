import { randomUUID } from 'node:crypto';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageSettlement } from '../db/tables/index.js';
import type { Outcome } from './settlement.schema.js';
import type { AttemptRow } from '../attempts/attempt.repository.js';
import {
  basisOf,
  costOf,
  type Corrected,
  type SettlementDecision,
} from './settlement.rules.js';

/** What the outcome of a provider call reads and writes on its attempt and its settlement record. */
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
      costUsd: costOf(outcome),
      basis: basisOf(outcome),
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
}

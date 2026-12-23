import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from '../counting/instant-text.mapper.js';
import { usageAttempt, usageOperation } from '../db/tables/index.js';
import type { Mode } from '../values/usage-value.schema.js';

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

/** Which estimates wait for their provider's record, and when each is read next. */
export class ReconciliationRepository {
  /**
   * USG-36: how much of the accounts' settled money, by account and mode, may still be corrected.
   * Only an estimate with a read due has a next read, for at most 24 hours (USG-68, USG-75), so the
   * index of the reads due holds all of them however long the history is.
   */
  async readProvisional(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<(accountId: string, mode: Mode) => bigint> {
    const { accountId, mode } = usageOperation;
    const sums = await db
      .select({
        accountId,
        mode,
        microusd: sql<string>`sum(${usageAttempt.costMicrousd})::text`,
      })
      .from(usageAttempt)
      .innerJoin(
        usageOperation,
        eq(usageOperation.id, usageAttempt.operationId),
      )
      .where(
        and(
          inArray(accountId, [...accountIds]),
          isNotNull(usageAttempt.reconcileAfter),
        ),
      )
      .groupBy(accountId, mode);
    return (account, inMode) =>
      BigInt(
        sums.find((s) => s.accountId === account && s.mode === inMode)
          ?.microusd ?? 0,
      );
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

import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageLimit,
  usageMeter,
  usageOperation,
  usageSettlement,
} from '../db/tables/index.js';
import type { Mode } from '../input/input-value.schema.js';
import { buildScopeKey, type Scope } from '../allowance/meters/meter.rules.js';

export type OperationSelector =
  { readonly operationId: string } | { readonly taskKey: string };

/** What the reads for people and consumers select. It writes nothing and locks nothing. */
export class UsageReportRepository {
  async findOperation(db: Executor, by: OperationSelector) {
    const [op] = await db
      .select()
      .from(usageOperation)
      .where(
        'operationId' in by
          ? eq(usageOperation.id, by.operationId)
          : eq(usageOperation.taskKey, by.taskKey),
      );
    return op;
  }

  /** In creation order. */
  readAttempts(db: Executor, operationId: string) {
    return db
      .select()
      .from(usageAttempt)
      .where(eq(usageAttempt.operationId, operationId))
      .orderBy(usageAttempt.createdAt, usageAttempt.id);
  }

  /** Who reported each charge, the first entry of an attempt's ledger (USG-40). */
  readReporters(db: Executor, operationId: string) {
    return db
      .select({
        attemptId: usageSettlement.attemptId,
        reporter: usageSettlement.reporter,
      })
      .from(usageSettlement)
      .innerJoin(usageAttempt, eq(usageAttempt.id, usageSettlement.attemptId))
      .where(
        and(
          eq(usageAttempt.operationId, operationId),
          eq(usageSettlement.seq, 1),
        ),
      );
  }

  /** The exact sum of the settled costs; null over none. */
  async sumCostUsd(db: Executor, operationId: string): Promise<string | null> {
    const [usd] = await db
      .select({ total: sql<string | null>`sum(${usageAttempt.costUsd})::text` })
      .from(usageAttempt)
      .where(eq(usageAttempt.operationId, operationId));
    return usd?.total ?? null;
  }

  readAllocations(db: Executor, operationId: string) {
    return db
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, operationId));
  }

  /** The account's meters in `mode`, in scope-key order, strictly after `after`. */
  readMeterPage(
    db: Executor,
    {
      accountId,
      mode,
      after,
      limit,
    }: {
      readonly accountId: string;
      readonly mode: Mode;
      readonly after: Scope | null;
      readonly limit: number;
    },
  ) {
    return db
      .select()
      .from(usageMeter)
      .where(
        and(
          eq(usageMeter.mode, mode),
          eq(usageMeter.accountId, accountId),
          after ? gt(usageMeter.scopeKey, buildScopeKey(after)) : undefined,
        ),
      )
      .orderBy(asc(usageMeter.scopeKey))
      .limit(limit);
  }

  /** The accounts' active lifetime limits over all spending. */
  readAllowances(db: Executor, ids: readonly string[]) {
    return db
      .select()
      .from(usageLimit)
      .where(
        and(
          inArray(usageLimit.accountId, [...ids]),
          eq(usageLimit.window, 'lifetime'),
          isNull(usageLimit.source),
          isNull(usageLimit.provider),
          isNull(usageLimit.item),
          isNull(usageLimit.retiredAt),
        ),
      );
  }

  /** The accounts' meters over all spending. */
  readSpent(db: Executor, ids: readonly string[]) {
    return db
      .select()
      .from(usageMeter)
      .where(
        and(
          inArray(usageMeter.accountId, [...ids]),
          isNull(usageMeter.source),
          isNull(usageMeter.provider),
          isNull(usageMeter.item),
        ),
      );
  }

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
}

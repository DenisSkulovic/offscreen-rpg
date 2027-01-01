import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageFreezeChange,
  usageLimit,
  usageMeter,
  usageOperation,
  usageSettlement,
} from '../db/tables/index.js';
import { operationSubject } from '../db/tables/operation.table.js';
import type { Mode } from '../input/input-value.schema.js';
import { buildScopeKey } from '../allowance/meters/meter.rules.js';
import type { Scope } from '../allowance/meters/meter.rules.js';

export type OperationSelector =
  { readonly operationId: string } | { readonly taskKey: string };

/** One page of an account's scopes in `mode`, after the scope `after` names. */
interface MeterPage {
  readonly accountId: string;
  readonly mode: Mode;
  readonly after: Scope | null;
  readonly limit: number;
}

/** What a page of spending tells of one scope. */
type ScopeSpent = Pick<
  typeof usageMeter.$inferSelect,
  'source' | 'provider' | 'item' | 'settledMicrousd'
>;

/** What an account's meter over everything tells. */
type AccountSpent = Pick<
  typeof usageMeter.$inferSelect,
  'accountId' | 'mode' | 'settledMicrousd'
>;

interface Reporter {
  readonly attemptId: string;
  readonly reporter: string;
}

interface ProvisionalSum {
  readonly accountId: string;
  readonly mode: Mode;
  readonly microusd: string;
}

/** What the reads for people and consumers select. It writes nothing and locks nothing. */
export class UsageReportRepository {
  async findOperation(
    db: Executor,
    by: OperationSelector,
  ): Promise<typeof usageOperation.$inferSelect | undefined> {
    const [op] = await db
      .select({
        ...getTableColumns(usageOperation),
        subjectId: operationSubject,
      })
      .from(usageOperation)
      .where(
        'operationId' in by
          ? eq(usageOperation.id, by.operationId)
          : eq(usageOperation.taskKey, by.taskKey),
      );
    return op;
  }

  /** An operation's attempts in creation order. */
  async listAttempts(
    db: Executor,
    operationId: string,
  ): Promise<readonly (typeof usageAttempt.$inferSelect)[]> {
    return await db
      .select()
      .from(usageAttempt)
      .where(eq(usageAttempt.operationId, operationId))
      .orderBy(usageAttempt.createdAt, usageAttempt.id);
  }

  /** Who reported each charge, the first entry of an attempt's settlement record (USG-249, USG-252). */
  async listReporters(
    db: Executor,
    operationId: string,
  ): Promise<readonly Reporter[]> {
    return await db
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

  async listAllocations(
    db: Executor,
    operationId: string,
  ): Promise<readonly (typeof usageAllocation.$inferSelect)[]> {
    return await db
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, operationId));
  }

  /** The page's meters in scope-key order (USG-65). */
  async listMeterPage(
    db: Executor,
    { accountId, mode, after, limit }: MeterPage,
  ): Promise<readonly ScopeSpent[]> {
    return await db
      .select({
        source: usageMeter.source,
        provider: usageMeter.provider,
        item: usageMeter.item,
        settledMicrousd: usageMeter.settledMicrousd,
      })
      .from(usageMeter)
      .where(
        and(
          eq(usageMeter.mode, mode),
          eq(usageMeter.accountId, accountId),
          after === null
            ? undefined
            : gt(usageMeter.scopeKey, buildScopeKey(after)),
        ),
      )
      .orderBy(asc(usageMeter.scopeKey))
      .limit(limit);
  }

  /** The accounts' active lifetime limits over all spending (USG-226). */
  async listAllowances(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<readonly (typeof usageLimit.$inferSelect)[]> {
    return await db
      .select()
      .from(usageLimit)
      .where(
        and(
          inArray(usageLimit.accountId, [...accountIds]),
          eq(usageLimit.window, 'lifetime'),
          isNull(usageLimit.source),
          isNull(usageLimit.provider),
          isNull(usageLimit.item),
          isNull(usageLimit.retiredAt),
        ),
      );
  }

  /** The accounts' meters over all spending (USG-226). */
  async listSpent(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<readonly AccountSpent[]> {
    return await db
      .select({
        accountId: usageMeter.accountId,
        mode: usageMeter.mode,
        settledMicrousd: usageMeter.settledMicrousd,
      })
      .from(usageMeter)
      .where(
        and(
          inArray(usageMeter.accountId, [...accountIds]),
          isNull(usageMeter.source),
          isNull(usageMeter.provider),
          isNull(usageMeter.item),
        ),
      );
  }

  /** The latest freeze change of each of the accounts that has one (USG-225). */
  async listLatestFreezes(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<
    readonly { readonly accountId: string | null; readonly frozen: boolean }[]
  > {
    const { accountId, frozen, version } = usageFreezeChange;
    return await db
      .selectDistinctOn([accountId], { accountId, frozen })
      .from(usageFreezeChange)
      .where(inArray(accountId, [...accountIds]))
      // Both descending: the unique index on account and version, read backwards.
      .orderBy(desc(accountId), desc(version));
  }

  /**
   * How much of the accounts' settled money, by account and mode, may still be corrected (USG-219).
   * Only an estimate with a read due has a next read, for at most 24 hours (USG-68, USG-75), so the
   * index of the reads due holds all of them however long the history is.
   */
  async listProvisional(
    db: Executor,
    accountIds: readonly string[],
  ): Promise<readonly ProvisionalSum[]> {
    const { accountId, mode } = usageOperation;
    return await db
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
  }
}

import { and, eq, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
  usageSettlement,
} from '../db/tables/index.js';

export type OperationSelector =
  { readonly operationId: string } | { readonly taskKey: string };

/** What the view of one operation reads. */
export class OperationViewRepository {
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
}

import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { iso } from '../counting/instant-text.mapper.js';
import {
  usageAccount,
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../db/tables/index.js';
import type { Route } from '../meters/meter.rules.js';
import type {
  AllocationRow,
  AttemptRow,
  OperationRow,
} from './ledger.types.js';

/** The one allocation of an operation and route. */
const allocationOfRoute = (operationId: string, route: Route) =>
  and(
    eq(usageAllocation.operationId, operationId),
    eq(usageAllocation.source, route.source),
    eq(usageAllocation.provider, route.provider),
    eq(usageAllocation.item, route.item),
  );

/** The rows several operations lock and change, and the facts they all read. */
export class LedgerRepository {
  /** The admission time: read once, after the finance lock is held. */
  async readClockTime(db: Executor): Promise<string> {
    const { rows } = await db.execute<{ at: string }>(
      sql`select ${iso(sql`clock_timestamp()`)} as at`,
    );
    const [row] = rows;
    if (row === undefined) {
      throw new Error('the clock was not read');
    }
    return row.at;
  }

  async accountExists(tx: Tx, accountId: string): Promise<boolean> {
    const [account] = await tx
      .select({ id: usageAccount.id })
      .from(usageAccount)
      .where(eq(usageAccount.id, accountId));
    return account !== undefined;
  }

  /** The operation, locked, with whether its deadline has passed. */
  async lockOperation(
    tx: Tx,
    operationId: string,
  ): Promise<OperationRow | undefined> {
    const [op] = await tx
      .select({
        ...getTableColumns(usageOperation),
        expired: sql<boolean>`${usageOperation.deadline} <= now()`,
      })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId))
      .for('update');
    return op;
  }

  /** The attempt, locked, or undefined when there is none. */
  async lockAttempt(
    tx: Tx,
    attemptId: string,
  ): Promise<AttemptRow | undefined> {
    const [attempt] = await tx
      .select()
      .from(usageAttempt)
      .where(eq(usageAttempt.id, attemptId))
      .for('update');
    return attempt;
  }

  /** The operation's allocation of this route, locked, or undefined when the route was not admitted. */
  async lockAllocation(
    tx: Tx,
    operationId: string,
    route: Route,
  ): Promise<AllocationRow | undefined> {
    const [allocation] = await tx
      .select()
      .from(usageAllocation)
      .where(allocationOfRoute(operationId, route))
      .for('update');
    return allocation;
  }

  async updateAllocation(
    tx: Tx,
    before: AllocationRow,
    set: { settledMicrousd?: bigint; reservedMicrousd?: bigint },
  ): Promise<AllocationRow> {
    const [after] = await tx
      .update(usageAllocation)
      .set(set)
      .where(allocationOfRoute(before.operationId, before))
      .returning();
    if (after === undefined) {
      throw new Error('the locked allocation was not updated');
    }
    return after;
  }
}

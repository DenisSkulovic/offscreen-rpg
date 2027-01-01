import { randomUUID } from 'node:crypto';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { PLATFORM_TIME_ZONE } from '../../db/calendar.types.js';
import type { ClosingOutcome } from '../../db/tables/column.table.js';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
  usageOperationWindow,
} from '../../db/tables/index.js';
import { operationSubject } from '../../db/tables/operation.table.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import type {
  DeliveryFacts,
  JoinedWindow,
  OpenedOperation,
  Opening,
  ReleasedAttempt,
} from './operation.rules.js';
import { UNSETTLED_CALL_COUNTS_FOR_MS } from './operation.rules.js';

export type OperationRow = StoredOperation & { readonly expired: boolean };

type StoredOperation = typeof usageOperation.$inferSelect;

interface Admission {
  readonly deadline: string;
  readonly at: string;
}

/** Operations, the windows they are counted in, and what closing one releases and reads. */
export class OperationRepository {
  /** The operation the task key already has, with its allocations. */
  async findByTaskKey(
    tx: Tx,
    {
      taskKey,
      deadline,
    }: { readonly taskKey: string; readonly deadline: string },
  ): Promise<OpenedOperation | undefined> {
    const [held] = await tx
      .select({
        ...getTableColumns(usageOperation),
        subjectId: operationSubject,
        sameDeadline: sql<boolean>`${usageOperation.deadline} = ${deadline}::timestamptz`,
      })
      .from(usageOperation)
      .where(eq(usageOperation.taskKey, taskKey));
    if (held === undefined) {
      return undefined;
    }
    const allocations = await tx
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, held.id));
    return { ...held, operationId: held.id, allocations };
  }

  /**
   * How many operations of the account, of this mode and purpose, count at `at` (USG-288, USG-289).
   * Both halves need a deadline later than an hour before `at`, so the history is not read (USG-270).
   */
  async countOpen(
    db: Executor,
    {
      accountId,
      mode,
      purpose,
    }: Pick<Opening, 'accountId' | 'mode' | 'purpose'>,
    at: string,
  ): Promise<number> {
    const { rows } = await db.execute<{ readonly counted: number }>(sql`
      SELECT
        count(*)::int AS counted
      FROM
        usage_operation AS operation
      WHERE
        operation.account_id = ${accountId}
        AND operation.mode = ${mode}
        AND operation.purpose = ${purpose}
        AND operation.deadline > ${at}::timestamptz - make_interval(secs => ${UNSETTLED_CALL_COUNTS_FOR_MS / 1000})
        AND (
          (
            operation.closed_at IS NULL
            AND operation.deadline > ${at}::timestamptz
          )
          -- A count, not EXISTS: PostgreSQL would answer that from every unsettled call there is.
          OR (
            SELECT
              count(*)
            FROM
              usage_attempt AS attempt
            WHERE
              attempt.operation_id = operation.id
              AND attempt.state = 'authorized'
          ) > 0
        )
    `);
    const [found] = rows;
    if (found === undefined) {
      throw new Error('the count of open operations returned no row');
    }
    return found.counted;
  }

  /**
   * Writes an admitted operation and records the elapsed windows it is counted in (USG-106). Its
   * allocations are `AllocationRepository`'s.
   */
  async insertOperation(
    tx: Tx,
    open: Opening,
    admitted: Admission & { readonly windows: readonly JoinedWindow[] },
  ): Promise<StoredOperation> {
    const op = await this.insertRow(tx, open, admitted);
    await this.recordWindows(tx, op.id, admitted.windows);
    return op;
  }

  /**
   * The operation, with whether its deadline has passed. It is held until the transaction ends, so
   * that nothing binds, closes or counts an attempt of it after it was read. Its payer's row is
   * held already: to lock it after the operation could be a deadlock (USG-303).
   */
  async lockOperation(
    tx: Tx,
    fin: FinanceLock,
    operationId: string,
  ): Promise<OperationRow | undefined> {
    const [op] = await tx
      .select({
        ...getTableColumns(usageOperation),
        expired: sql<boolean>`${usageOperation.deadline} <= clock_timestamp()`,
      })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId))
      .for('update');
    if (op !== undefined) {
      fin.assertHoldsPayer(op.accountId);
    }
    return op;
  }

  async bindExecution(
    tx: Tx,
    {
      operationId,
      execution,
    }: { readonly operationId: string; readonly execution: string },
  ): Promise<void> {
    await tx
      .update(usageOperation)
      .set({ execution })
      .where(eq(usageOperation.id, operationId));
  }

  /** Counts one more attempt of the locked operation. */
  async countAttempt(tx: Tx, op: OperationRow): Promise<void> {
    await tx
      .update(usageOperation)
      .set({ attemptCount: op.attemptCount + 1 })
      .where(eq(usageOperation.id, op.id));
  }

  /** Releases every reserved attempt of the operation and returns what each one held (USG-199). */
  async releaseReserved(
    tx: Tx,
    operationId: string,
  ): Promise<readonly ReleasedAttempt[]> {
    return await tx
      .update(usageAttempt)
      .set({ state: 'released', endedAt: sql`now()` })
      .where(
        and(
          eq(usageAttempt.operationId, operationId),
          eq(usageAttempt.state, 'reserved'),
        ),
      )
      .returning({
        source: usageAttempt.source,
        provider: usageAttempt.provider,
        item: usageAttempt.item,
        amount: usageAttempt.amountMicrousd,
      });
  }

  async markClosed(
    tx: Tx,
    operationId: string,
    outcome: ClosingOutcome,
  ): Promise<void> {
    const [closed] = await tx
      .update(usageOperation)
      .set({ closedAt: sql`now()`, outcome })
      .where(eq(usageOperation.id, operationId))
      .returning({ id: usageOperation.id });
    if (closed === undefined) {
      throw new Error('the locked operation was not updated');
    }
  }

  async findDeliveryFacts(
    tx: Tx,
    operationId: string,
  ): Promise<DeliveryFacts | undefined> {
    const [op] = await tx
      .select({ closedAt: usageOperation.closedAt })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId));
    if (op === undefined) {
      return undefined;
    }
    const states = await tx
      .selectDistinct({ state: usageAttempt.state })
      .from(usageAttempt)
      .where(eq(usageAttempt.operationId, operationId));
    return {
      closed: op.closedAt !== null,
      states: states.map(({ state }) => state),
    };
  }

  private async insertRow(
    tx: Tx,
    open: Opening,
    { deadline, at }: Admission,
  ): Promise<StoredOperation> {
    const [op] = await tx
      .insert(usageOperation)
      .values({
        id: randomUUID(),
        taskKey: open.taskKey,
        mode: open.mode,
        accountId: open.accountId,
        capMicrousd: open.capMicrousd,
        maxAttempts: open.maxAttempts,
        deadline,
        actorId: open.actorId,
        purpose: open.purpose,
        subjectId: open.subjectId,
        storyId: open.subjectId,
        openedAt: sql`${at}::timestamptz`,
        openedDay: sql`(${at}::timestamptz AT TIME ZONE ${PLATFORM_TIME_ZONE})::date`,
        attemptCount: 0,
      })
      .returning();
    if (op === undefined) {
      throw new Error('the operation insert returned no row');
    }
    return op;
  }

  /** Records each window the operation is counted in, creating those it opens (USG-64). */
  private async recordWindows(
    tx: Tx,
    operationId: string,
    windows: readonly JoinedWindow[],
  ): Promise<void> {
    for (const { limitId, startsAt, opensMinutes } of windows) {
      if (opensMinutes !== null) {
        await tx.execute(sql`
          INSERT INTO
            usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
          VALUES
            (
              ${limitId}::uuid,
              ${startsAt}::timestamptz,
              ${startsAt}::timestamptz + make_interval(mins => ${opensMinutes}),
              0
            )
        `);
      }
      await tx
        .insert(usageOperationWindow)
        .values({ operationId, limitId, startsAt });
    }
  }
}

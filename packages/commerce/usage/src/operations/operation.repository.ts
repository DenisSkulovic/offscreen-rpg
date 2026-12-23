import { randomUUID } from 'node:crypto';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
  usageOperationWindow,
} from '../db/tables/index.js';
import type {
  MeterRepository,
  MovingOperation,
} from '../meters/meter.repository.js';
import { describePosition, type Route } from '../meters/meter.rules.js';
import { PLATFORM_TIME_ZONE } from '../db/calendar.types.js';
import type { JoinedWindow, Opening } from './operation.rules.js';

export type OperationRow = typeof usageOperation.$inferSelect & {
  readonly expired: boolean;
};
export type AllocationRow = typeof usageAllocation.$inferSelect;

interface MoneyChange {
  readonly settledMicrousd?: bigint;
  readonly reservedMicrousd?: bigint;
}

/** The one allocation of an operation and route. */
const matchAllocation = (operationId: string, route: Route) =>
  and(
    eq(usageAllocation.operationId, operationId),
    eq(usageAllocation.source, route.source),
    eq(usageAllocation.provider, route.provider),
    eq(usageAllocation.item, route.item),
  );

/** Operations and their allocations. An allocation's money changes only here, with its meters. */
export class OperationRepository {
  constructor(private readonly meters: MeterRepository) {}

  /** The operation the task key already has, with its allocations. */
  async findByTaskKey(tx: Tx, taskKey: string, deadline: string) {
    const [held] = await tx
      .select({
        ...getTableColumns(usageOperation),
        sameDeadline: sql<boolean>`${usageOperation.deadline} = ${deadline}::timestamptz`,
      })
      .from(usageOperation)
      .where(eq(usageOperation.taskKey, taskKey));
    const allocations = held
      ? await tx
          .select()
          .from(usageAllocation)
          .where(eq(usageAllocation.operationId, held.id))
      : [];
    return held && { ...held, operationId: held.id, allocations };
  }

  /**
   * Writes an admitted operation with its allocations, records the elapsed windows it is counted
   * in (USG-64) and holds each allocation in every scope it belongs to (USG-9).
   */
  async insertOperation(
    tx: Tx,
    open: Opening,
    admitted: {
      readonly deadline: string;
      readonly at: string;
      readonly windows: readonly JoinedWindow[];
    },
  ) {
    const op = await this.insertRows(tx, open, admitted);
    await this.recordWindows(tx, op.id, admitted.windows);
    await this.holdAllocations(tx, op, open.allocations);
    return op;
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

  /** The operation's allocation of this route, locked, or undefined when the route was not admitted. */
  async lockAllocation(
    tx: Tx,
    operationId: string,
    route: Route,
  ): Promise<AllocationRow | undefined> {
    const [allocation] = await tx
      .select()
      .from(usageAllocation)
      .where(matchAllocation(operationId, route))
      .for('update');
    return allocation;
  }

  lockAllocations(tx: Tx, operationId: string): Promise<AllocationRow[]> {
    return tx
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, operationId))
      .for('update');
  }

  /**
   * The one way an allocation's money changes: writes the change, if there is one, and moves the
   * meters with it (USG-38). `wasClosed`: whether the operation was closed before this change, when
   * closing it is what changed the money (USG-33). The operation must already be locked.
   */
  async changeAllocation(
    tx: Tx,
    op: MovingOperation & { readonly closedAt: string | null },
    before: AllocationRow,
    change: MoneyChange & { readonly wasClosed?: boolean },
  ): Promise<AllocationRow> {
    const { wasClosed = op.closedAt !== null, ...money } = change;
    let after = before;
    if (Object.keys(money).length > 0) {
      const [updated] = await tx
        .update(usageAllocation)
        .set(money)
        .where(matchAllocation(before.operationId, before))
        .returning();
      if (updated === undefined) {
        throw new Error('the locked allocation was not updated');
      }
      after = updated;
    }
    await this.meters.moveMeters(tx, {
      op,
      route: after,
      before: describePosition({ closed: wasClosed }, before),
      after: describePosition({ closed: op.closedAt !== null }, after),
    });
    return after;
  }

  async bindExecution(
    tx: Tx,
    operationId: string,
    execution: string,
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

  /** Releases every reserved attempt of the operation and returns what each one held. */
  releaseReserved(tx: Tx, operationId: string) {
    return tx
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
    outcome: 'delivered' | 'failed',
  ) {
    const [closed] = await tx
      .update(usageOperation)
      .set({ closedAt: sql`now()`, outcome })
      .where(eq(usageOperation.id, operationId))
      .returning();
    if (closed === undefined) {
      throw new Error('the locked operation was not updated');
    }
    return closed;
  }

  /** Whether the operation is closed and which states its attempts are in; undefined when there is none. */
  async readDeliveryFacts(tx: Tx, operationId: string) {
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

  private async insertRows(
    tx: Tx,
    open: Opening,
    { deadline, at }: { readonly deadline: string; readonly at: string },
  ) {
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
        storyId: open.storyId,
        openedAt: sql`${at}::timestamptz`,
        openedDay: sql`(${at}::timestamptz at time zone ${PLATFORM_TIME_ZONE})::date`,
        attemptCount: 0,
      })
      .returning();
    if (op === undefined) {
      throw new Error('the operation insert returned no row');
    }
    await tx.insert(usageAllocation).values(
      open.allocations.map((a) => ({
        operationId: op.id,
        source: a.source,
        provider: a.provider,
        item: a.item,
        capMicrousd: a.maxMicrousd,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
      })),
    );
    return op;
  }

  /** Records each window the operation is counted in, creating those it opens. */
  private async recordWindows(
    tx: Tx,
    operationId: string,
    windows: readonly JoinedWindow[],
  ): Promise<void> {
    for (const { limitId, startsAt, opensMinutes } of windows) {
      if (opensMinutes !== null) {
        await tx.execute(sql`
          insert into usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
          values (${limitId}::uuid, ${startsAt}::timestamptz,
                  ${startsAt}::timestamptz + make_interval(mins => ${opensMinutes}), 0)`);
      }
      await tx
        .insert(usageOperationWindow)
        .values({ operationId, limitId, startsAt });
    }
  }

  private async holdAllocations(
    tx: Tx,
    op: MovingOperation,
    allocations: Opening['allocations'],
  ): Promise<void> {
    for (const a of allocations) {
      await this.meters.moveMeters(tx, {
        op,
        route: a,
        before: undefined,
        after: describePosition(
          { closed: false },
          {
            capMicrousd: a.maxMicrousd,
            settledMicrousd: 0n,
            reservedMicrousd: 0n,
          },
        ),
      });
    }
  }
}

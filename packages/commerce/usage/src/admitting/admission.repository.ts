import { randomUUID } from 'node:crypto';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  usageAllocation,
  usageOperation,
  usageOperationWindow,
} from '../db/tables/index.js';
import type { MeterRepository } from '../meters/meter.repository.js';
import { describePosition, PLATFORM_TIME_ZONE } from '../meters/meter.rules.js';
import type { JoinedWindow, Opening } from './admission.rules.js';

/** What opening an operation reads and writes. */
export class AdmissionRepository {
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
    op: Parameters<MeterRepository['moveMeters']>[1]['op'],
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

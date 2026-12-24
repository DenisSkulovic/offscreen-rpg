import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type {
  MeterRepository,
  MovingOperation,
} from '../../allowance/meters/meter.repository.js';
import {
  describeNewPosition,
  describePosition,
  type Route,
} from '../../allowance/meters/meter.rules.js';
import { usageAllocation } from '../../db/tables/index.js';
import type { Opening } from './operation.rules.js';

export type AllocationRow = typeof usageAllocation.$inferSelect;

/** An operation whose allocations change; it must already be locked. */
type ChangingOperation = MovingOperation & { readonly closedAt: string | null };

interface MoneyChange {
  readonly settledMicrousd?: bigint;
  readonly reservedMicrousd?: bigint;
}

/** An operation's budget by route. Its money changes only here, and the meters move with it (USG-38). */
export class AllocationRepository {
  constructor(private readonly meters: MeterRepository) {}

  /** Writes a new operation's allocations and holds each in every scope it belongs to (USG-9). */
  async insertAllocations(
    tx: Tx,
    op: MovingOperation & { readonly id: string },
    allocations: Opening['allocations'],
  ): Promise<void> {
    await tx.insert(usageAllocation).values(
      allocations.map((a) => ({
        operationId: op.id,
        source: a.source,
        provider: a.provider,
        item: a.item,
        capMicrousd: a.maxMicrousd,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
      })),
    );
    for (const a of allocations) {
      await this.meters.moveMeters(tx, {
        op,
        route: a,
        before: undefined,
        after: describeNewPosition(a.maxMicrousd),
      });
    }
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
      .where(this.matchAllocation(operationId, route))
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

  /** Writes new amounts of an allocation. */
  async changeAllocation(
    tx: Tx,
    op: ChangingOperation,
    before: AllocationRow,
    change: MoneyChange,
  ): Promise<void> {
    const after = await this.writeMoney(tx, before, change);
    const closed = op.closedAt !== null;
    await this.meters.moveMeters(tx, {
      op,
      route: after,
      before: describePosition({ closed }, before),
      after: describePosition({ closed }, after),
    });
  }

  /**
   * Returns what the operation's closing released on this route. The meters move even when nothing
   * was: a closed operation no longer holds the rest of its allocation (USG-33).
   */
  async releaseOnClose(
    tx: Tx,
    closed: MovingOperation,
    before: AllocationRow,
    releasedMicrousd: bigint,
  ): Promise<void> {
    const after =
      releasedMicrousd === 0n
        ? before
        : await this.writeMoney(tx, before, {
            reservedMicrousd: before.reservedMicrousd - releasedMicrousd,
          });
    await this.meters.moveMeters(tx, {
      op: closed,
      route: after,
      before: describePosition({ closed: false }, before),
      after: describePosition({ closed: true }, after),
    });
  }

  private async writeMoney(
    tx: Tx,
    before: AllocationRow,
    change: MoneyChange,
  ): Promise<AllocationRow> {
    const [updated] = await tx
      .update(usageAllocation)
      .set(change)
      .where(this.matchAllocation(before.operationId, before))
      .returning();
    if (updated === undefined) {
      throw new Error('the locked allocation was not updated');
    }
    return updated;
  }

  /** The one allocation of an operation and route. */
  private matchAllocation(operationId: string, route: Route) {
    return and(
      eq(usageAllocation.operationId, operationId),
      eq(usageAllocation.source, route.source),
      eq(usageAllocation.provider, route.provider),
      eq(usageAllocation.item, route.item),
    );
  }
}

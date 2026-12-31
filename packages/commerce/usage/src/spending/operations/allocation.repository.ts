import { and, eq } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type {
  MeterMovementRepository,
  MovingOperation,
} from '../../allowance/meters/meter-movement.repository.js';
import {
  describeNewPosition,
  describePosition,
} from '../../allowance/meters/meter.rules.js';
import type { Route } from '../../allowance/meters/meter.rules.js';
import { usageAllocation } from '../../db/tables/index.js';
import type { Opening } from './operation.rules.js';

type AllocationRow = typeof usageAllocation.$inferSelect;

/** An allocation as it stands before a change, with its operation; both must already be locked. */
interface LockedAllocation {
  readonly op: MovingOperation & { readonly closedAt: string | null };
  readonly allocation: AllocationRow;
}

interface MoneyChange {
  readonly settledMicrousd?: bigint;
  readonly reservedMicrousd?: bigint;
}

/** An operation's budget by route. Its money changes only here, and the meters move with it (USG-242). */
export class AllocationRepository {
  constructor(private readonly meters: MeterMovementRepository) {}

  /** Writes a new operation's allocations and holds each in every scope it belongs to (USG-242). */
  async insertAllocations(
    tx: Tx,
    op: MovingOperation,
    allocations: Opening['allocations'],
  ): Promise<void> {
    await tx.insert(usageAllocation).values(
      allocations.map(({ source, provider, item, maxMicrousd }) => ({
        operationId: op.id,
        source,
        provider,
        item,
        capMicrousd: maxMicrousd,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
      })),
    );
    for (const allocation of allocations) {
      await this.meters.moveMeters(tx, {
        op,
        route: allocation,
        before: undefined,
        after: describeNewPosition(allocation.maxMicrousd),
      });
    }
  }

  /**
   * The operation's allocation of this route, or undefined when the route was not admitted. It is
   * held until the transaction ends, because its new amounts are worked out from what was read.
   */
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

  /** Every allocation of an operation that closes, held as `lockAllocation` holds one. */
  async lockAllocations(
    tx: Tx,
    operationId: string,
  ): Promise<readonly AllocationRow[]> {
    return await tx
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, operationId))
      .for('update');
  }

  /** Writes new amounts of an allocation. */
  async changeAllocation(
    tx: Tx,
    { op, allocation }: LockedAllocation,
    change: MoneyChange,
  ): Promise<void> {
    const after = await this.writeMoney(tx, allocation, change);
    const closed = op.closedAt !== null;
    await this.meters.moveMeters(tx, {
      op,
      route: after,
      before: describePosition({ closed }, allocation),
      after: describePosition({ closed }, after),
    });
  }

  /**
   * Returns what the operation's closing released on this route. The meters move even when nothing
   * was: a closed operation no longer holds the rest of its allocation (USG-199).
   */
  async releaseOnClose(
    tx: Tx,
    { op, allocation }: LockedAllocation,
    releasedMicrousd: bigint,
  ): Promise<void> {
    const after =
      releasedMicrousd === 0n
        ? allocation
        : await this.writeMoney(tx, allocation, {
            reservedMicrousd: allocation.reservedMicrousd - releasedMicrousd,
          });
    await this.meters.moveMeters(tx, {
      op,
      route: after,
      before: describePosition({ closed: false }, allocation),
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
  private matchAllocation(operationId: string, route: Route): SQL | undefined {
    return and(
      eq(usageAllocation.operationId, operationId),
      eq(usageAllocation.source, route.source),
      eq(usageAllocation.provider, route.provider),
      eq(usageAllocation.item, route.item),
    );
  }
}

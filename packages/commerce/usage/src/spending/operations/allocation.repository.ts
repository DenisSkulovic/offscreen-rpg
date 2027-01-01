import { and, eq } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { Route } from '../../allowance/meters/meter.rules.js';
import type { Movement } from '../../allowance/meters/movement.rules.js';
import { usageAllocation } from '../../db/tables/index.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import type { Opening } from './operation.rules.js';

type AllocationRow = typeof usageAllocation.$inferSelect;

/** An allocation as it stands before a change, with its operation; both must already be locked. */
interface LockedAllocation {
  readonly op: Movement['op'];
  readonly allocation: AllocationRow;
}

interface MoneyChange {
  readonly settledMicrousd?: bigint;
  readonly reservedMicrousd?: bigint;
}

/** An operation's budget by route. Its money changes only here, and what settles is noted for the totals (USG-242). */
export class AllocationRepository {
  /** Writes a new operation's allocations, nothing of them settled or reserved. */
  async insertAllocations(
    tx: Tx,
    operationId: string,
    allocations: Opening['allocations'],
  ): Promise<void> {
    await tx.insert(usageAllocation).values(
      allocations.map(({ source, provider, item, maxMicrousd }) => ({
        operationId,
        source,
        provider,
        item,
        capMicrousd: maxMicrousd,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
      })),
    );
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
    fin: FinanceLock,
    { op, allocation }: LockedAllocation,
    change: MoneyChange,
  ): Promise<void> {
    const after = await this.writeMoney(tx, allocation, change);
    fin.noteMovement({
      op,
      route: after,
      settled: after.settledMicrousd - allocation.settledMicrousd,
    });
  }

  /** Returns what the operation's closing released on this route. It changes no total (USG-299). */
  async releaseOnClose(
    tx: Tx,
    allocation: AllocationRow,
    releasedMicrousd: bigint,
  ): Promise<void> {
    if (releasedMicrousd !== 0n) {
      await this.writeMoney(tx, allocation, {
        reservedMicrousd: allocation.reservedMicrousd - releasedMicrousd,
      });
    }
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

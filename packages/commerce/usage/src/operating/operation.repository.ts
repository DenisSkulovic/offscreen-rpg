import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../db/tables/index.js';
import type { AllocationRow } from '../ledger/ledger.types.js';

/** What binding and closing an operation write. */
export class OperationRepository {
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

  lockAllocations(tx: Tx, operationId: string): Promise<AllocationRow[]> {
    return tx
      .select()
      .from(usageAllocation)
      .where(eq(usageAllocation.operationId, operationId))
      .for('update');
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
}

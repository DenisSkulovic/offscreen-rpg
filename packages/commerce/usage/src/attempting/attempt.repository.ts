import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageOperation } from '../db/tables/index.js';
import type { OperationRow } from '../ledger/ledger.types.js';
import type { Reservation } from './attempt.rules.js';

/** What reserving, authorizing and releasing one provider call read and write. */
export class AttemptRepository {
  /** The attempt this key already has in the operation, if any. */
  async findByKey(tx: Tx, operationId: string, attemptKey: string) {
    const [existing] = await tx
      .select()
      .from(usageAttempt)
      .where(
        and(
          eq(usageAttempt.operationId, operationId),
          eq(usageAttempt.attemptKey, attemptKey),
        ),
      );
    return existing;
  }

  /** Inserts the reserved attempt, counts it on its operation and returns its id. */
  async insertReserved(
    tx: Tx,
    op: OperationRow,
    call: Reservation,
  ): Promise<string> {
    const attemptId = randomUUID();
    await tx.insert(usageAttempt).values({
      id: attemptId,
      operationId: op.id,
      attemptKey: call.attemptKey,
      source: call.source,
      provider: call.provider,
      item: call.item,
      host: call.host ?? null,
      amountMicrousd: call.amountMicrousd,
      state: 'reserved',
    });
    return attemptId;
  }

  async countAttempt(tx: Tx, op: OperationRow): Promise<void> {
    await tx
      .update(usageOperation)
      .set({ attemptCount: op.attemptCount + 1 })
      .where(eq(usageOperation.id, op.id));
  }

  async markAuthorized(tx: Tx, attemptId: string): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ state: 'authorized', authorizedAt: sql`now()` })
      .where(eq(usageAttempt.id, attemptId));
  }

  async markReleased(tx: Tx, attemptId: string): Promise<void> {
    await tx
      .update(usageAttempt)
      .set({ state: 'released', endedAt: sql`now()` })
      .where(eq(usageAttempt.id, attemptId));
  }
}

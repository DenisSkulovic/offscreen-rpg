import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageOperation } from '../db/tables/index.js';
import type { OperationRow } from '../operations/operation.repository.js';
import type { Reservation } from './attempt.rules.js';

export type AttemptRow = typeof usageAttempt.$inferSelect;

/** What one provider call reads and writes, from its reservation to its clearance. */
export class AttemptRepository {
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

  /** Inserts the reserved attempt and returns its id. */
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

  /** The attempt of this key, when `binding` is its operation's execution. */
  async findBoundAttempt(
    tx: Tx,
    {
      operationId,
      attemptKey,
      binding,
    }: {
      readonly operationId: string;
      readonly attemptKey: string;
      readonly binding: string;
    },
  ) {
    const [attempt] = await tx
      .select({
        attemptId: usageAttempt.id,
        state: usageAttempt.state,
        amountMicrousd: usageAttempt.amountMicrousd,
        costMicrousd: usageAttempt.costMicrousd,
        effectId: usageAttempt.effectId,
      })
      .from(usageAttempt)
      .innerJoin(
        usageOperation,
        eq(usageOperation.id, usageAttempt.operationId),
      )
      .where(
        and(
          eq(usageAttempt.operationId, operationId),
          eq(usageAttempt.attemptKey, attemptKey),
          eq(usageOperation.execution, binding),
        ),
      );
    return attempt;
  }
}

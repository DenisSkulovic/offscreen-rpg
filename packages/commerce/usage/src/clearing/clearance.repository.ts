import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAttempt, usageOperation } from '../db/tables/index.js';

/** What the two clearance reads need. */
export class ClearanceRepository {
  async findOperation(tx: Tx, operationId: string) {
    const [op] = await tx
      .select({ closedAt: usageOperation.closedAt })
      .from(usageOperation)
      .where(eq(usageOperation.id, operationId));
    return op;
  }

  async readAttemptStates(tx: Tx, operationId: string) {
    const states = await tx
      .selectDistinct({ state: usageAttempt.state })
      .from(usageAttempt)
      .where(eq(usageAttempt.operationId, operationId));
    return states.map(({ state }) => state);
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

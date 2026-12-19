import { and, eq, inArray } from 'drizzle-orm';
import {
  closeOperation,
  financeTransaction,
} from '@offscreen/usage/composition';
import type { StoryPlayConfig } from '../commands/shared.js';
import { storyAttempt } from '../db/tables/progression.js';
import type { AttemptContext, FailureReason } from './context.js';

/** The states an executor or recovery may still end; erasure marks `failed` before the attempt notices. */
const ENDABLE = new Set(['admitted', 'running', 'sealed', 'held', 'failed']);

/** What closing an attempt needs: its operation and the execution it is bound to (null: never bound). */
export type ClosingAttempt = Pick<
  AttemptContext,
  'attemptId' | 'operationId'
> & {
  readonly executionRef: string | null;
};

/**
 * A known failure (SP-46, SP-172): the attempt is `failed` with its reason and the operation is
 * closed as failed under this execution, in one finance transaction. An attempt with a
 * cancellation request (SP-131) fails as `cancelled`; one already failed only has its operation
 * closed.
 */
export async function failAttempt(
  config: Pick<StoryPlayConfig, 'db' | 'clock'>,
  context: ClosingAttempt,
  reason: FailureReason,
): Promise<'failed' | 'other'> {
  const result = await financeTransaction(config.db, async (tx, fin) => {
    const [row] = await tx
      .select()
      .from(storyAttempt)
      .where(eq(storyAttempt.id, context.attemptId))
      .for('update');
    if (row === undefined || !ENDABLE.has(row.state)) {
      return 'other' as const;
    }
    if (row.state !== 'failed') {
      await tx
        .update(storyAttempt)
        .set({
          state: 'failed',
          failureReason: row.cancelRequestedAt === null ? reason : 'cancelled',
          updatedAt: config.clock().toISOString(),
        })
        .where(eq(storyAttempt.id, context.attemptId));
    }
    const closed = await closeOperation(tx, fin, {
      operationId: context.operationId,
      execution: context.executionRef,
      outcome: 'failed',
    });
    if (closed.status !== 'closed') {
      throw new Error(`failed close refused: ${closed.status}`);
    }
    return 'failed' as const;
  });
  if (result.status !== 'committed') {
    throw new Error(`the failure was not recorded: ${result.status}`);
  }
  return result.value;
}

/** SP-172: an unknown outcome is `held`; nothing is closed and recovery decides. */
export async function holdAttempt(
  config: Pick<StoryPlayConfig, 'db' | 'clock'>,
  attemptId: string,
): Promise<void> {
  await config.db
    .update(storyAttempt)
    .set({ state: 'held', updatedAt: config.clock().toISOString() })
    .where(
      and(
        eq(storyAttempt.id, attemptId),
        inArray(storyAttempt.state, ['running', 'sealed']),
      ),
    );
}

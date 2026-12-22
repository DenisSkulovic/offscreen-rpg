import { and, eq, inArray } from 'drizzle-orm';
import { settleOpenCallsIn } from '@offscreen/model-execution';
import { lockStoryRoot } from '@offscreen/stories';
import { usageOf, type FinanceLock } from '@offscreen/usage/composition';
import type { CallTally, StoryPlayConfig, Tx } from '../commands/shared.js';
import { FAILURE_REASONS, storyAttempt } from '../db/tables/progression.js';
import { reportAttemptEnd } from './reports.js';
import type { HoldReason } from './turn-result.js';
import type { AttemptContext, FailureReason } from './context.js';

/** The states an executor or recovery may still end; erasure marks `failed` before the attempt notices. */
const ENDABLE = new Set(['admitted', 'running', 'sealed', 'held', 'failed']);

/** What closing an attempt needs: its operation and the execution it is bound to (null: never bound). */
export type ClosingAttempt = Pick<
  AttemptContext,
  'attemptId' | 'operationId'
> & {
  readonly executionRef: string | null;
  /** The calls of the run that closes it, for its end report (SP-227). */
  readonly tally?: Readonly<CallTally> | undefined;
};

/** A finance transaction's two handles. */
export interface Finance {
  readonly tx: Tx;
  readonly fin: FinanceLock;
}

/**
 * A known failure (SP-46, SP-172), inside a finance transaction: the attempt is `failed` with its
 * reason, the calls it left open are settled (SP-64) and the operation is closed as failed under
 * this execution. An attempt with a
 * cancellation request (SP-131) fails as `cancelled`; one already failed only has its operation
 * closed. Answers the reason on record.
 */
export async function failAttemptIn(
  { tx, fin }: Finance,
  config: Pick<StoryPlayConfig, 'clock' | 'usage'>,
  context: ClosingAttempt,
  reason: FailureReason,
): Promise<{ readonly reason: FailureReason } | 'other'> {
  const ofAttempt = eq(storyAttempt.id, context.attemptId);
  const [story] = await tx
    .select({ id: storyAttempt.storyId })
    .from(storyAttempt)
    .where(ofAttempt);
  if (story === undefined) {
    return 'other';
  }
  // The story before the attempt, as every settlement locks them.
  await lockStoryRoot(tx, story.id);
  const [row] = await tx
    .select()
    .from(storyAttempt)
    .where(ofAttempt)
    .for('update');
  if (row === undefined || !ENDABLE.has(row.state)) {
    return 'other';
  }
  // A row already failed (erasure marks it first) keeps the reason it holds.
  const recorded =
    FAILURE_REASONS.find((known) => known === row.failureReason) ??
    (row.cancelRequestedAt === null ? reason : 'cancelled');
  if (row.state !== 'failed') {
    await tx
      .update(storyAttempt)
      .set({
        state: 'failed',
        failureReason: recorded,
        updatedAt: config.clock().toISOString(),
      })
      .where(ofAttempt);
  }
  if (context.executionRef !== null) {
    await settleOpenCallsIn(tx, fin, {
      usage: config.usage,
      operationId: context.operationId,
      execution: context.executionRef,
      scope: {
        id: story.id,
        lock: async (held) => {
          await lockStoryRoot(held, story.id);
        },
      },
    });
  }
  const closed = await usageOf(config).closeOperation(tx, fin, {
    operationId: context.operationId,
    execution: context.executionRef,
    outcome: 'failed',
  });
  if (closed.status !== 'closed') {
    throw new Error(`failed close refused: ${closed.status}`);
  }
  return { reason: recorded };
}

/** `failAttemptIn` in a finance transaction of its own, then the end report (SP-227). */
export async function failAttempt(
  config: Pick<StoryPlayConfig, 'db' | 'clock' | 'usage' | 'attemptEnded'>,
  context: ClosingAttempt,
  reason: FailureReason,
): Promise<{ readonly reason: FailureReason } | 'other'> {
  const result = await usageOf(config).financeTransaction(
    config.db,
    (tx, fin) => failAttemptIn({ tx, fin }, config, context, reason),
  );
  if (result.status !== 'committed') {
    throw new Error(`the failure was not recorded: ${result.status}`);
  }
  if (result.value !== 'other') {
    await reportAttemptEnd(config, context.attemptId, {
      outcome: 'failed',
      reason: result.value.reason,
      tally: context.tally,
    });
  }
  return result.value;
}

/** SP-172: an unknown outcome is `held`; nothing is closed and recovery decides. */
export async function holdAttempt(
  config: Pick<StoryPlayConfig, 'db' | 'clock' | 'usage' | 'attemptEnded'>,
  attemptId: string,
  reason: HoldReason,
  tally?: Readonly<CallTally>,
): Promise<void> {
  const held = await config.db
    .update(storyAttempt)
    .set({ state: 'held', updatedAt: config.clock().toISOString() })
    .where(
      and(
        eq(storyAttempt.id, attemptId),
        inArray(storyAttempt.state, ['running', 'sealed']),
      ),
    )
    .returning({ id: storyAttempt.id });
  if (held.length > 0) {
    await reportAttemptEnd(config, attemptId, {
      outcome: 'held',
      reason,
      tally,
    });
  }
}

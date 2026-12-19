import { and, eq, notExists } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import {
  attemptClearance,
  financeTransaction,
} from '@offscreen/usage/composition';
import type { StoryPlayConfig } from '../commands/shared.js';
import {
  storyModelCall,
  storyToolCall,
  storyWorkspaceRevision,
} from '../db/tables/records.js';

/** The calls a model call's row can be in when its execution ended: `authorized` and `held` are open. */
const OPEN_CALL_STATES: ReadonlySet<string> = new Set(['authorized', 'held']);

/** The row state Usage's record of a call's physical attempt supports, or none while it is unknown. */
function resolvedState(found: {
  readonly state: string;
  readonly status: string;
}): 'released' | 'settled' | undefined {
  if (found.state === 'released') {
    return 'released';
  }
  return found.status === 'clear' ? 'settled' : undefined;
}

/**
 * SP-112, SP-115: whether every model call of an attempt whose execution ended is settled or
 * released and every tool effect is known. An open call is resolved from Usage's record of its
 * exact physical attempt (settled with no open flag, or released) and its row follows; nothing is
 * sent. A call still unknown keeps the attempt held. An `unknown` tool effect is resolved first: a
 * write commits its revisions in the same transaction as its call row, so a row no revision
 * references did not apply, and it is removed for the replay to apply once (SP-112).
 */
export async function allCallsKnown(
  config: Pick<StoryPlayConfig, 'db'>,
  attempt: {
    readonly attemptId: string;
    readonly storyId: string;
    readonly operationId: string;
    readonly executionRef: string;
  },
): Promise<boolean> {
  const { db } = config;
  await removeUnappliedUnknownEffects(db, attempt.attemptId);
  if (await hasUnknownToolEffect(db, attempt.attemptId)) {
    return false;
  }
  const calls = await db
    .select()
    .from(storyModelCall)
    .where(eq(storyModelCall.attemptId, attempt.attemptId));
  let known = true;
  for (const call of calls) {
    if (!OPEN_CALL_STATES.has(call.state)) {
      continue;
    }
    const result = await financeTransaction(db, async (tx, fin) => {
      await lockStoryRoot(tx, attempt.storyId);
      const found = await attemptClearance(tx, fin, {
        operationId: attempt.operationId,
        attemptKey: call.reservationKey,
        binding: attempt.executionRef,
      });
      if (found.status === 'absent' || !('state' in found)) {
        return false;
      }
      const next = resolvedState(found);
      if (next === undefined) {
        return false;
      }
      await tx
        .update(storyModelCall)
        .set({ state: next })
        .where(
          and(
            eq(storyModelCall.id, call.id),
            eq(storyModelCall.state, call.state),
          ),
        );
      return true;
    });
    known = result.status === 'committed' && result.value && known;
  }
  return known;
}

/** SP-115: whether any tool effect of the attempt is still unknown. */
async function hasUnknownToolEffect(
  db: StoryPlayConfig['db'],
  attemptId: string,
): Promise<boolean> {
  const [unknownTool] = await db
    .select({ key: storyToolCall.effectKey })
    .from(storyToolCall)
    .where(
      and(
        eq(storyToolCall.attemptId, attemptId),
        eq(storyToolCall.state, 'unknown'),
      ),
    )
    .limit(1);
  return unknownTool !== undefined;
}

/** SP-112: an `unknown` call row that no workspace revision references proves the effect did not apply. */
async function removeUnappliedUnknownEffects(
  db: StoryPlayConfig['db'],
  attemptId: string,
): Promise<void> {
  await db.delete(storyToolCall).where(
    and(
      eq(storyToolCall.attemptId, attemptId),
      eq(storyToolCall.state, 'unknown'),
      notExists(
        db
          .select({ one: storyWorkspaceRevision.stepId })
          .from(storyWorkspaceRevision)
          .where(
            and(
              eq(storyWorkspaceRevision.attemptId, storyToolCall.attemptId),
              eq(storyWorkspaceRevision.toolCallKey, storyToolCall.effectKey),
            ),
          ),
      ),
    ),
  );
}

/** Whether every model call of the attempt holds its committed result: only a tool effect can have held it. */
export async function everyCallAccepted(
  db: StoryPlayConfig['db'],
  attemptId: string,
): Promise<boolean> {
  const calls = await db
    .select({ state: storyModelCall.state })
    .from(storyModelCall)
    .where(eq(storyModelCall.attemptId, attemptId));
  return calls.every((c) => c.state === 'accepted');
}

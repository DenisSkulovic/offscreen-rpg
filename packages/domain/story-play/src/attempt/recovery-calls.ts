import { and, eq, notExists } from 'drizzle-orm';
import { settleOpenCalls } from '@offscreen/model-execution';
import { lockStoryRoot } from '@offscreen/stories';
import type { StoryPlayConfig } from '../commands/shared.js';
import { storyToolCall, storyWorkspaceRevision } from '../db/tables/records.js';
import type { HoldReason } from './turn-result.js';

/**
 * SP-112, SP-115: which outcome of an attempt is still unknown, if any: every model call of an attempt whose execution ended is settled or
 * released (`settleOpenCalls` of model execution, which sends nothing) and every tool effect must
 * be known. One still unknown keeps the attempt held. An `unknown` tool effect is resolved first: a
 * write commits its revisions in the same transaction as its call row, so a row no revision
 * references did not apply, and it is removed for the replay to apply once (SP-112).
 */
export async function unknownOutcomeOf(
  config: Pick<StoryPlayConfig, 'db' | 'usage'>,
  attempt: {
    readonly attemptId: string;
    readonly storyId: string;
    readonly operationId: string;
    readonly executionRef: string;
  },
): Promise<HoldReason | undefined> {
  const { db } = config;
  await removeUnappliedUnknownEffects(db, attempt.attemptId);
  if (await hasUnknownToolEffect(db, attempt.attemptId)) {
    return 'unknown_tool_effect';
  }
  const resolved = await settleOpenCalls(db, {
    usage: config.usage,
    operationId: attempt.operationId,
    execution: attempt.executionRef,
    traceAttributes: {
      'offscreen.story.id': attempt.storyId,
      'offscreen.story.attempt.id': attempt.attemptId,
    },
    scope: {
      id: attempt.storyId,
      lock: async (tx) => {
        await lockStoryRoot(tx, attempt.storyId);
      },
    },
  });
  return resolved ? undefined : 'unknown_model_outcome';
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

import { eq, sql } from 'drizzle-orm';
import { disposeImageJobs, settleOpenCalls } from '@offscreen/model-execution';
import { lockStoryRoot } from '@offscreen/stories';
import { eraseScope } from '@offscreen/text-versioning/store';
import { z } from 'zod';
import { failAttempt } from '../attempt/close.js';
import type { StoryPlayConfig } from '../commands/shared.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { NON_FINAL_ATTEMPT_STATES } from '../db/tables/progression.js';

const nonFinal = sql.raw(
  NON_FINAL_ATTEMPT_STATES.map((s) => `'${s}'`).join(', '),
);

const endedAttempt = z.object({
  id: z.string(),
  operation_id: z.string(),
  execution_ref: z.string().nullable(),
});

/** SP-131: settles what an ended attempt left open and closes its operation. */
async function closeEnded(
  config: StoryPlayConfig,
  storyId: string,
  row: z.infer<typeof endedAttempt>,
): Promise<void> {
  const attempt = {
    attemptId: row.id,
    operationId: row.operation_id,
    executionRef: row.execution_ref,
  };
  try {
    if (attempt.executionRef !== null) {
      await settleOpenCalls(config.db, {
        operationId: attempt.operationId,
        execution: attempt.executionRef,
        scope: {
          id: storyId,
          lock: async (tx) => {
            await lockStoryRoot(tx, storyId);
          },
        },
      });
    }
    await failAttempt(config, attempt, 'cancelled');
  } catch (error) {
    console.error(`story play: attempt ${row.id} was not closed`, error);
  }
}

/**
 * SP-130, SP-131: one transaction under the story lock erases every text of the story, records a
 * cancellation request on each running attempt (its executor stops, settles and fails it, SP-64)
 * and fails every other non-final attempt as `cancelled`. The failed ones are then closed in Usage.
 *
 * SP-218: the story's illustration records, which are derived copies, are deleted and their jobs'
 * stored images and provider jobs are queued for disposal in the same transaction (the recovery
 * pass works the queue). A job still pending meets the erasure as a subject that is gone and
 * closes its own funded operation.
 */
export async function eraseStory(
  config: StoryPlayConfig,
  storyId: string,
): Promise<void> {
  const ended = await config.db.transaction(async (tx) => {
    if ((await lockStoryRoot(tx, storyId)) === undefined) {
      return [];
    }
    await eraseScope(tx, storyId);
    const erased = await tx
      .delete(storyIllustration)
      .where(eq(storyIllustration.storyId, storyId))
      .returning({ jobId: storyIllustration.jobId });
    await disposeImageJobs(
      tx,
      erased.map(({ jobId }) => jobId),
    );
    const inStory = sql`step_id in (select id from story_step where story_id = ${storyId})`;
    await tx.execute(sql`
      update story_attempt set cancel_requested_at = now(), updated_at = now()
      where state = 'running' and cancel_requested_at is null and ${inStory}`);
    const { rows } = await tx.execute(sql`
      update story_attempt set state = 'failed', failure_reason = 'cancelled', updated_at = now()
      where state in (${nonFinal}) and state <> 'running' and ${inStory}
      returning id, operation_id, execution_ref`);
    return rows;
  });
  for (const row of ended) {
    await closeEnded(config, storyId, endedAttempt.parse(row));
  }
  try {
    await config.notify(storyId);
  } catch (error) {
    console.error(`story play: story ${storyId} was not announced`, error);
  }
}

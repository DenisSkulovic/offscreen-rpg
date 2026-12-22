import { eq, sql } from 'drizzle-orm';
import {
  disposeImageJobs,
  settleOpenCallsIn,
} from '@offscreen/model-execution';
import { lockStoryRoot } from '@offscreen/stories';
import { eraseScope } from '@offscreen/text-versioning/store';
import { usageOf } from '@offscreen/usage/composition';
import { z } from 'zod';
import { failAttemptIn, type Finance } from '../attempt/close.js';
import { reportAttemptEnd } from '../attempt/reports.js';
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

/**
 * SP-131: settles what an ended attempt left open and closes its operation, in the erasure's
 * transaction. Answers what to report once that has committed.
 */
async function closeEnded(
  finance: Finance,
  config: StoryPlayConfig,
  storyId: string,
  row: z.infer<typeof endedAttempt>,
): Promise<() => Promise<void>> {
  const attempt = {
    attemptId: row.id,
    operationId: row.operation_id,
    executionRef: row.execution_ref,
  };
  const calls =
    attempt.executionRef === null
      ? undefined
      : await settleOpenCallsIn(finance.tx, finance.fin, {
          usage: config.usage,
          operationId: attempt.operationId,
          execution: attempt.executionRef,
          scope: {
            id: storyId,
            lock: async (held) => {
              await lockStoryRoot(held, storyId);
            },
          },
        });
  const failed = await failAttemptIn(finance, config, attempt, 'cancelled');
  return async () => {
    calls?.report();
    if (failed !== 'other') {
      await reportAttemptEnd(config, row.id, {
        outcome: 'failed',
        reason: failed.reason,
      });
    }
  };
}

/**
 * SP-130, SP-131: one finance transaction under the story lock erases every text of the story,
 * records a cancellation request on each running attempt (its executor stops, settles and fails
 * it, SP-64), and fails every other non-final attempt as `cancelled`, settling its open calls and
 * closing its operation. When it cannot commit, nothing is erased and the caller repeats it.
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
  const erasure = await usageOf(config).financeTransaction(
    config.db,
    async (tx, fin) => {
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
      const reports = [];
      for (const row of rows) {
        reports.push(
          await closeEnded(
            { tx, fin },
            config,
            storyId,
            endedAttempt.parse(row),
          ),
        );
      }
      return reports;
    },
  );
  if (erasure.status !== 'committed') {
    throw new Error(`the erasure was not recorded: ${erasure.status}`);
  }
  for (const report of erasure.value) {
    await report();
  }
  try {
    await config.notify(storyId);
  } catch (error) {
    console.error(`story play: story ${storyId} was not announced`, error);
  }
}

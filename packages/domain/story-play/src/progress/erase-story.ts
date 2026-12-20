import { and, eq, ne, sql } from 'drizzle-orm';
import { storyMode } from '../commands/story.js';
import { queueDisposal } from '../illustrations/disposal.js';
import { lockStoryRoot } from '@offscreen/stories';
import { eraseScope } from '@offscreen/text-versioning/store';
import type { StoryPlayConfig } from '../commands/shared.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { NON_FINAL_ATTEMPT_STATES } from '../db/tables/progression.js';

const nonFinal = sql.raw(
  NON_FINAL_ATTEMPT_STATES.map((s) => `'${s}'`).join(', '),
);

/**
 * SP-130, SP-131: one transaction under the story lock erases every text of the story, records a
 * cancellation request on each running attempt (its executor stops, settles and fails it, SP-64)
 * and fails every other non-final attempt as `cancelled`. The Usage operations are not touched,
 * so settlement stays possible.
 *
 * SP-218: the story's shown and failed illustration records, which are derived copies, are
 * deleted and each one's stored image and provider job are queued for disposal in the same
 * transaction (the recovery pass works the queue). A pending one stays until its job meets the erasure, ends
 * and deletes itself, because only that job can close its funded operation.
 */
export async function eraseStory(
  config: StoryPlayConfig,
  storyId: string,
): Promise<void> {
  await config.db.transaction(async (tx) => {
    if ((await lockStoryRoot(tx, storyId)) === undefined) {
      return;
    }
    await eraseScope(tx, storyId);
    const erased = await tx
      .delete(storyIllustration)
      .where(
        and(
          eq(storyIllustration.storyId, storyId),
          ne(storyIllustration.state, 'pending'),
        ),
      )
      .returning();
    const reached = erased.flatMap(({ id, requestId }) =>
      requestId === null ? [] : [{ id, requestId }],
    );
    if (reached.length > 0) {
      const mode = await storyMode(tx, storyId);
      for (const row of reached) {
        await queueDisposal(tx, row, mode);
      }
    }
    const inStory = sql`step_id in (select id from story_step where story_id = ${storyId})`;
    await tx.execute(sql`
      update story_attempt set cancel_requested_at = now(), updated_at = now()
      where state = 'running' and cancel_requested_at is null and ${inStory}`);
    await tx.execute(sql`
      update story_attempt set state = 'failed', failure_reason = 'cancelled', updated_at = now()
      where state in (${nonFinal}) and state <> 'running' and ${inStory}`);
  });
  try {
    await config.notify(storyId);
  } catch (error) {
    console.error(`story play: story ${storyId} was not announced`, error);
  }
}

import { sql } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import { eraseStoryTexts } from '../content/erase.js';
import type { StoryPlayConfig } from '../commands/shared.js';
import { NON_FINAL_ATTEMPT_STATES } from '../db/tables/progression.js';

const nonFinal = sql.raw(
  NON_FINAL_ATTEMPT_STATES.map((s) => `'${s}'`).join(', '),
);

/**
 * SP-130, SP-131: one transaction under the story lock erases every text of the story and marks
 * each non-final attempt `failed` with reason `cancelled`, which the attempt's executor reads as
 * "send no new call" (SP-64). The Usage operations are not touched, so settlement stays possible.
 */
export async function eraseStory(
  config: StoryPlayConfig,
  storyId: string,
): Promise<void> {
  await config.db.transaction(async (tx) => {
    if ((await lockStoryRoot(tx, storyId)) === undefined) {
      return;
    }
    await eraseStoryTexts(tx, storyId);
    await tx.execute(sql`
      update story_attempt set state = 'failed', failure_reason = 'cancelled', updated_at = now()
      where state in (${nonFinal})
        and step_id in (select id from story_step where story_id = ${storyId})`);
  });
  try {
    await config.notify(storyId);
  } catch (error) {
    console.error(`story play: story ${storyId} was not announced`, error);
  }
}

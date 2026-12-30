import type { Harness } from './harness.js';

/**
 * Writes that a passage ends its story, the latest one unless another is named, past the guard of
 * its words: no submission can yet.
 */
export async function endStory(h: Harness, storyId: string, passage?: number) {
  await h.exec(
    'alter table story_passage disable trigger story_passage_guard_words',
  );
  await h.exec(
    `update story_passage set options = '[]', ends = true
     where story_id = $1
       and "number" = coalesce($2::int, (select max("number") from story_passage where story_id = $1))`,
    [storyId, passage ?? null],
  );
  await h.exec(
    'alter table story_passage enable trigger story_passage_guard_words',
  );
}

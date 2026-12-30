import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { StoryContent } from './story-erasure.types.js';

/**
 * SP-318: the words that Story Play's rows hold outside the texts, emptied once the story's texts are
 * erased; the database allows these columns no other change (SP-345).
 */
export class StoryWordsRepository implements StoryContent {
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    await tx.execute(sql`
      update story_passage set title = '', options = '[]', scene = null, at_hand = '[]'
      where story_id = ${storyId}`);
    await tx.execute(sql`
      update story_setup set at_hand = '[]' where story_id = ${storyId}`);
    await tx.execute(sql`
      update story_step set capture = jsonb_set(capture, '{references}', (
        select coalesce(jsonb_agg(jsonb_set(r.value, '{alias}', '""') order by r.n), '[]')
        from jsonb_array_elements(capture -> 'references') with ordinality as r(value, n)))
      where story_id = ${storyId} and capture ? 'references'`);
    // One new id for each file, so that its revisions stay one file.
    await tx.execute(sql`
      with files as materialized (
        select step_id, path, gen_random_uuid()::text as id
        from story_workspace_revision
        where step_id in (select id from story_step where story_id = ${storyId})
        group by step_id, path)
      update story_workspace_revision r set path = files.id from files
      where r.step_id in (select id from story_step where story_id = ${storyId})
        and r.step_id = files.step_id and r.path = files.path`);
    // Emptied, not removed: that a proposal was sealed stays known (SP-248).
    await tx.execute(sql`
      update story_attempt set proposal = '{}'
      where story_id = ${storyId} and proposal is not null`);
  }
}

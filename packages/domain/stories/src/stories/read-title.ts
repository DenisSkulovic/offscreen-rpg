import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story } from '../db/tables.js';
import { UNTITLED_STORY_TITLE } from '../schemas.js';

/** STY-6: the story's title, or `undefined` when no such story exists. Decides no authority. */
export async function readStoryTitle(
  tx: Db | Tx,
  storyId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ title: story.title })
    .from(story)
    .where(eq(story.id, storyId));
  if (row === undefined) {
    return undefined;
  }
  return row.title.trim() === '' ? UNTITLED_STORY_TITLE : row.title;
}

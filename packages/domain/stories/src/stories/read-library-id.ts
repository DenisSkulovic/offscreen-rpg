import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story } from '../db/tables.js';

/** STY-7: the id of the story's Library, or `undefined` when no such story exists. Takes no lock. */
export async function readStoryLibraryId(
  tx: Db | Tx,
  storyId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ libraryId: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  return row?.libraryId;
}

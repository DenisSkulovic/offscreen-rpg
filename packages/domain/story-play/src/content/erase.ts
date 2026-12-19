import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/**
 * Erases every text of the story (SP-130): the payload goes, the row stays as a tombstone,
 * and an erased id is never revived. The whole story goes at once, so no chain keeps a live
 * dependent of an erased base. The caller holds the story's lock; returns the count erased.
 */
export async function eraseStoryTexts(
  tx: Tx,
  storyId: string,
): Promise<number> {
  const result = await tx.execute(sql`
    update story_text set payload = null, base_id = null, erased_at = now()
    where story_id = ${storyId} and erased_at is null`);
  return result.rowCount ?? 0;
}

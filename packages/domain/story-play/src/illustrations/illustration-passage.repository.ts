import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage } from '../db/tables/progression.table.js';

/** The published passage an illustration is of. */
export class IllustrationPassageRepository {
  /** The text id of a published passage, which every one has; none when there is no such passage. */
  async findPassageTextId(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ textId: storyPassage.textId })
      .from(storyPassage)
      .where(
        and(
          eq(storyPassage.storyId, storyId),
          eq(storyPassage.number, passage),
        ),
      );
    return row?.textId;
  }
}

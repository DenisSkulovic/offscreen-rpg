import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage, storyStep } from '../db/tables/progression.table.js';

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

  /** The configuration revision that the step of a published passage was admitted on. */
  async findPassageRevision(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<number | undefined> {
    const [row] = await tx
      .select({ revision: storyStep.configurationRevision })
      .from(storyStep)
      .where(
        and(
          eq(storyStep.storyId, storyId),
          eq(storyStep.publishedPassage, passage),
        ),
      );
    return row?.revision;
  }
}

import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage } from '../db/tables/progression.table.js';

/** A passage's edition and documents at hand. */
export class LibraryRepository {
  async findPassage(tx: Tx, storyId: string, number: number) {
    const [row] = await tx
      .select()
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    return row;
  }

  async listPassageEditions(tx: Tx, storyId: string) {
    return await tx
      .select({
        number: storyPassage.number,
        edition: storyPassage.libraryEdition,
      })
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId))
      .orderBy(asc(storyPassage.number));
  }
}

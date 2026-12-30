import { and, asc, desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage } from '../db/tables/progression.table.js';
import { storySetup } from '../db/tables/setup.table.js';

/** The edition and documents at hand of a passage; passage 0 is the current setup (SP-371). */
export class LibraryRepository {
  async findPassage(tx: Tx, storyId: string, number: number) {
    if (number === 0) {
      return await this.findCurrentSetup(tx, storyId);
    }
    const [row] = await tx
      .select({
        libraryEdition: storyPassage.libraryEdition,
        atHand: storyPassage.atHand,
      })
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

  private async findCurrentSetup(tx: Tx, storyId: string) {
    const [row] = await tx
      .select({
        libraryEdition: storySetup.libraryEdition,
        atHand: storySetup.atHand,
      })
      .from(storySetup)
      .where(eq(storySetup.storyId, storyId))
      .orderBy(desc(storySetup.number))
      .limit(1);
    return row;
  }
}

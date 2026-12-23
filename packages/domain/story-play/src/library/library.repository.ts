import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPassage } from '../db/tables/progression.table.js';
import { storyDocumentClass } from '../db/tables/record.table.js';

/** A passage's edition and documents at hand, and the spoiler classes of a Library. */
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

  /** Which of the documents are classed ordinary. */
  async listOrdinary(
    tx: Tx,
    libraryId: string,
    documentIds: readonly string[],
  ): Promise<Set<string>> {
    if (documentIds.length === 0) {
      return new Set();
    }
    const rows = await tx
      .select({ id: storyDocumentClass.documentId })
      .from(storyDocumentClass)
      .where(
        and(
          eq(storyDocumentClass.libraryId, libraryId),
          eq(storyDocumentClass.class, 'ordinary'),
          inArray(storyDocumentClass.documentId, [...documentIds]),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /** Every spoiler-sensitive document the Library has had. */
  async listSpoilers(tx: Tx, libraryId: string): Promise<string[]> {
    const rows = await tx
      .select({ id: storyDocumentClass.documentId })
      .from(storyDocumentClass)
      .where(
        and(
          eq(storyDocumentClass.libraryId, libraryId),
          eq(storyDocumentClass.class, 'spoiler_sensitive'),
        ),
      );
    return rows.map((r) => r.id);
  }
}

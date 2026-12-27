import { and, count, eq, inArray } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyDocumentClass } from '../db/tables/record.table.js';

/** The classes of a Library's documents: ordinary or spoiler-sensitive. */
export class DocumentClassRepository {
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

  /** How many spoiler-sensitive documents the Library has had over its lifetime. */
  async countSpoilers(tx: Tx, libraryId: string): Promise<number> {
    const [held] = await tx
      .select({ n: count() })
      .from(storyDocumentClass)
      .where(
        and(
          eq(storyDocumentClass.libraryId, libraryId),
          eq(storyDocumentClass.class, 'spoiler_sensitive'),
        ),
      );
    return held?.n ?? 0;
  }

  async saveDocumentClasses(
    tx: Tx,
    classes: (typeof storyDocumentClass.$inferInsert)[],
  ): Promise<void> {
    await tx.insert(storyDocumentClass).values(classes);
  }
}

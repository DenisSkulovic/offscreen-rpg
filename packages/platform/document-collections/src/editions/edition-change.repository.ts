import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionDocumentVersion } from '../db/tables.js';
import type { EditionRef } from './edition.types.js';

/** Reads which documents ended, started or were replaced at an edition. */
export class EditionChangeRepository {
  /** At most `fetch` changed documents after the cursor, in document-id order. */
  list(
    tx: Tx,
    ref: EditionRef,
    afterDocumentId: string | undefined,
    fetch: number,
  ) {
    // Intervals end exclusively: a version that ends at the edition is the "before" side,
    // a version that starts at it is the "after" side.
    const side = (column: 'toEdition' | 'fromEdition', name: string) =>
      tx.$with(name).as(
        tx
          .select({
            documentId: collectionDocumentVersion.documentId,
            versionId: collectionDocumentVersion.versionId,
            path: collectionDocumentVersion.path,
          })
          .from(collectionDocumentVersion)
          .where(
            and(
              eq(collectionDocumentVersion.collectionId, ref.collectionId),
              eq(collectionDocumentVersion[column], ref.edition),
            ),
          ),
      );
    const ended = side('toEdition', 'ended');
    const started = side('fromEdition', 'started');
    const documentId = sql<string>`coalesce(${ended.documentId}, ${started.documentId})`;
    return tx
      .with(ended, started)
      .select({
        documentId,
        beforeVersionId: ended.versionId,
        beforePath: ended.path,
        afterVersionId: started.versionId,
        afterPath: started.path,
      })
      .from(ended)
      .fullJoin(started, eq(started.documentId, ended.documentId))
      .where(
        afterDocumentId === undefined
          ? undefined
          : gt(documentId, sql`${afterDocumentId}::uuid`),
      )
      .orderBy(asc(documentId))
      .limit(fetch);
  }
}

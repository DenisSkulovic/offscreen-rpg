import { and, desc, eq, lt } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionDocumentVersion } from '../db/tables.js';

/** One history page request of one document. */
export interface VersionPage {
  readonly collectionId: string;
  readonly documentId: string;
  /** The last edition a version may have begun at; none for the whole history. */
  readonly upToEdition?: number;
  readonly beforeEdition?: number | undefined;
  readonly fetch: number;
}

/** Reads the retained versions of one document. */
export class DocumentVersionRepository {
  /** At most `fetch` versions, newest first, before the cursor. */
  list(tx: Tx, page: VersionPage) {
    const { upToEdition, beforeEdition } = page;
    return tx
      .select({
        documentId: collectionDocumentVersion.documentId,
        versionId: collectionDocumentVersion.versionId,
        fromEdition: collectionDocumentVersion.fromEdition,
        toEdition: collectionDocumentVersion.toEdition,
        path: collectionDocumentVersion.path,
        title: collectionDocumentVersion.title,
      })
      .from(collectionDocumentVersion)
      .where(
        and(
          eq(collectionDocumentVersion.collectionId, page.collectionId),
          eq(collectionDocumentVersion.documentId, page.documentId),
          upToEdition === undefined
            ? undefined
            : lt(collectionDocumentVersion.fromEdition, upToEdition + 1),
          beforeEdition === undefined
            ? undefined
            : lt(collectionDocumentVersion.fromEdition, beforeEdition),
        ),
      )
      .orderBy(desc(collectionDocumentVersion.fromEdition))
      .limit(page.fetch);
  }
}

import { and, asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storedText } from '@offscreen/text-versioning/db';
import {
  collectionDocumentVersion,
  collectionEdition,
} from '../../db/tables.js';
import { liveAt } from '../../editions/edition-scope.mapper.js';
import type { EditionRef } from '../../editions/edition.types.js';

const bodyOfVersion = and(
  eq(storedText.scopeId, collectionDocumentVersion.collectionId),
  eq(storedText.id, collectionDocumentVersion.bodyTextId),
);

/** The edition that introduced the version, whose creation dates the file. */
const introducedBy = and(
  eq(collectionEdition.collectionId, collectionDocumentVersion.collectionId),
  eq(collectionEdition.edition, collectionDocumentVersion.fromEdition),
);

const startsWith = (prefix: string) =>
  sql`starts_with(${collectionDocumentVersion.path}, ${prefix})`;

/** The documents of one edition seen as files by their logical paths. */
export class EditionFileRepository {
  /** Rows of the edition whose logical path is under `directory` ('' = root). */
  listUnder(tx: Tx, ref: EditionRef, directory: string) {
    const prefix = directory === '' ? '' : `${directory}/`;
    return tx
      .select({
        path: collectionDocumentVersion.path,
        utf8Bytes: storedText.byteLength,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .innerJoin(collectionEdition, introducedBy)
      .where(and(liveAt(ref), prefix === '' ? undefined : startsWith(prefix)))
      .orderBy(asc(collectionDocumentVersion.path));
  }

  async hasUnder(tx: Tx, ref: EditionRef, prefix: string): Promise<boolean> {
    const rows = await tx
      .select({ path: collectionDocumentVersion.path })
      .from(collectionDocumentVersion)
      .where(and(liveAt(ref), startsWith(prefix)))
      .limit(1);
    return rows.length > 0;
  }

  async findFile(tx: Tx, ref: EditionRef, path: string) {
    const [row] = await tx
      .select({
        documentId: collectionDocumentVersion.documentId,
        textId: collectionDocumentVersion.bodyTextId,
        utf8Bytes: storedText.byteLength,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .innerJoin(collectionEdition, introducedBy)
      .where(and(liveAt(ref), eq(collectionDocumentVersion.path, path)));
    return row;
  }
}

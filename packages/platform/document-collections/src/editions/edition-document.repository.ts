import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storedText } from '@offscreen/text-versioning/db';
import { collectionDocumentVersion } from '../db/tables.js';
import { maskedOut } from '../search/mask.mapper.js';
import { liveAt } from './edition-scope.mapper.js';
import type { EditionRef } from './edition.types.js';

/** What narrows a listing of the documents live at an edition. */
export interface DocumentFilter {
  readonly path?: string | undefined;
  readonly pathPrefix?: string | undefined;
  readonly afterPath?: string | undefined;
  /** Documents left out before paging, already normalized. */
  readonly excluded?: ReadonlySet<string> | undefined;
}

const summaryColumns = {
  documentId: collectionDocumentVersion.documentId,
  versionId: collectionDocumentVersion.versionId,
  path: collectionDocumentVersion.path,
  title: collectionDocumentVersion.title,
  mediaType: collectionDocumentVersion.mediaType,
  labels: collectionDocumentVersion.labels,
  utf8Bytes: storedText.byteLength,
};

const bodyOfVersion = and(
  eq(storedText.scopeId, collectionDocumentVersion.collectionId),
  eq(storedText.id, collectionDocumentVersion.bodyTextId),
);

function narrowedBy(filter: DocumentFilter) {
  const { path, pathPrefix, afterPath, excluded } = filter;
  return and(
    excluded === undefined
      ? undefined
      : maskedOut(collectionDocumentVersion.documentId, excluded),
    path === undefined ? undefined : eq(collectionDocumentVersion.path, path),
    pathPrefix === undefined
      ? undefined
      : sql`starts_with(${collectionDocumentVersion.path}, ${pathPrefix})`,
    afterPath === undefined
      ? undefined
      : gt(collectionDocumentVersion.path, afterPath),
  );
}

/** Reads the document versions live at an exact edition. */
export class EditionDocumentRepository {
  /** At most `fetch` documents in path order, with each text's digest. */
  listPage(tx: Tx, ref: EditionRef, filter: DocumentFilter, fetch: number) {
    return tx
      .select({ ...summaryColumns, digest: storedText.digest })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .where(and(liveAt(ref), narrowedBy(filter)))
      .orderBy(asc(collectionDocumentVersion.path))
      .limit(fetch);
  }

  /** The live row of one document; `versionId` pins the version. */
  async findLive(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    versionId: string | undefined,
  ) {
    const [row] = await tx
      .select({
        ...summaryColumns,
        textId: collectionDocumentVersion.bodyTextId,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .where(
        and(
          liveAt(ref),
          eq(collectionDocumentVersion.documentId, documentId),
          versionId === undefined
            ? undefined
            : eq(collectionDocumentVersion.versionId, versionId),
        ),
      );
    return row;
  }

  /** Title and labels of those of the versions that are live at the edition. */
  listMetadata(tx: Tx, ref: EditionRef, versionIds: string[]) {
    return tx
      .select({
        documentId: collectionDocumentVersion.documentId,
        versionId: collectionDocumentVersion.versionId,
        title: collectionDocumentVersion.title,
        labels: collectionDocumentVersion.labels,
      })
      .from(collectionDocumentVersion)
      .where(
        and(
          liveAt(ref),
          inArray(collectionDocumentVersion.versionId, versionIds),
        ),
      );
  }
}

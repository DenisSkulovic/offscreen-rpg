import { and, asc, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storedText } from '@offscreen/text-versioning/db';
import { collectionDocumentVersion, collectionEdition } from '../db/index.js';
import { maskedOut } from '../masks/mask.mapper.js';
import { liveAt } from './edition-scope.mapper.js';
import type {
  ChangedDocument,
  EditionRef,
  ExactDocument,
  FileBody,
  FileRow,
  LiveDocument,
  RetainedVersion,
  VersionMetadata,
} from './edition.types.js';

/** One history page request of one document. */
export interface VersionPage {
  readonly collectionId: string;
  readonly documentId: string;
  /** The last edition a version may have begun at; none for the whole history. */
  readonly upToEdition?: number;
  readonly beforeEdition?: number | undefined;
  readonly fetch: number;
}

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

/** The edition that introduced the version, whose creation dates the file. */
const introducedBy = and(
  eq(collectionEdition.collectionId, collectionDocumentVersion.collectionId),
  eq(collectionEdition.edition, collectionDocumentVersion.fromEdition),
);

/** Reads of document versions: live at an exact edition, retained, or changed at one. */
export class DocumentVersionRepository {
  /** At most `fetch` documents in path order, with each text's digest. */
  async listPage(
    tx: Tx,
    ref: EditionRef,
    filter: DocumentFilter,
    fetch: number,
  ): Promise<ExactDocument[]> {
    return await tx
      .select({ ...summaryColumns, digest: storedText.digest })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .where(and(liveAt(ref), this.narrowedBy(filter)))
      .orderBy(asc(collectionDocumentVersion.path))
      .limit(fetch);
  }

  /** The live row of one document; `versionId` pins the version. */
  async findLive(
    tx: Tx,
    ref: EditionRef,
    documentId: string,
    versionId: string | undefined,
  ): Promise<LiveDocument | undefined> {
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
  async listMetadata(
    tx: Tx,
    ref: EditionRef,
    versionIds: readonly string[],
  ): Promise<VersionMetadata[]> {
    return await tx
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
          inArray(collectionDocumentVersion.versionId, [...versionIds]),
        ),
      );
  }

  /** At most `fetch` versions, newest first, before the cursor. */
  async listHistory(tx: Tx, page: VersionPage): Promise<RetainedVersion[]> {
    const { upToEdition, beforeEdition } = page;
    return await tx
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

  /** At most `fetch` changed documents after the cursor, in document-id order. */
  async listChanges(
    tx: Tx,
    ref: EditionRef,
    afterDocumentId: string | undefined,
    fetch: number,
  ): Promise<ChangedDocument[]> {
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
    return await tx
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

  /** Rows of the edition whose logical path is under `directory` ('' = root). */
  async listUnder(
    tx: Tx,
    ref: EditionRef,
    directory: string,
  ): Promise<FileRow[]> {
    const prefix = directory === '' ? '' : `${directory}/`;
    return await tx
      .select({
        path: collectionDocumentVersion.path,
        utf8Bytes: storedText.byteLength,
        modifiedAt: collectionEdition.createdAt,
      })
      .from(collectionDocumentVersion)
      .innerJoin(storedText, bodyOfVersion)
      .innerJoin(collectionEdition, introducedBy)
      .where(
        and(liveAt(ref), prefix === '' ? undefined : this.underPrefix(prefix)),
      )
      .orderBy(asc(collectionDocumentVersion.path));
  }

  async hasUnder(tx: Tx, ref: EditionRef, prefix: string): Promise<boolean> {
    const rows = await tx
      .select({ path: collectionDocumentVersion.path })
      .from(collectionDocumentVersion)
      .where(and(liveAt(ref), this.underPrefix(prefix)))
      .limit(1);
    return rows.length > 0;
  }

  async findFile(
    tx: Tx,
    ref: EditionRef,
    path: string,
  ): Promise<FileBody | undefined> {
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

  private narrowedBy(filter: DocumentFilter): SQL | undefined {
    const { path, pathPrefix, afterPath, excluded } = filter;
    return and(
      excluded === undefined
        ? undefined
        : maskedOut(collectionDocumentVersion.documentId, excluded),
      path === undefined ? undefined : eq(collectionDocumentVersion.path, path),
      pathPrefix === undefined ? undefined : this.underPrefix(pathPrefix),
      afterPath === undefined
        ? undefined
        : gt(collectionDocumentVersion.path, afterPath),
    );
  }

  private underPrefix(prefix: string): SQL {
    return sql`starts_with(${collectionDocumentVersion.path}, ${prefix})`;
  }
}

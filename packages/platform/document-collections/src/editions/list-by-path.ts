import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionContent, collectionDocumentVersion } from '../db/tables.js';
import { NOT_AVAILABLE, type NotAvailable } from '../operations.js';
import {
  editionExists,
  liveAt,
  MAX_PAGE,
  type DocumentSummary,
  type EditionRef,
  type ExactAuthorize,
} from './read.js';

/** A path listing: the document at one exact path, or the documents under a path prefix. */
export interface PathListing {
  readonly ref: EditionRef;
  readonly path?: string;
  readonly pathPrefix?: string;
  readonly afterPath?: string;
  readonly limit?: number;
  readonly authorize: ExactAuthorize;
}

/**
 * The live documents at an exact edition narrowed by path (DC-102), in path order, a page at
 * a time. The caller authorizes (DC-47); the prefix is matched literally.
 */
export async function listDocumentsByPathAt(
  tx: Tx,
  input: PathListing,
): Promise<
  | {
      readonly kind: 'ok';
      readonly documents: readonly DocumentSummary[];
      readonly nextAfterPath?: string;
    }
  | NotAvailable
> {
  await input.authorize(tx);
  if (!(await editionExists(tx, input.ref))) {
    return NOT_AVAILABLE;
  }
  const limit = Math.min(Math.max(input.limit ?? MAX_PAGE, 1), MAX_PAGE);
  const { path, pathPrefix, afterPath } = input;
  const rows = await tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      utf8Bytes: collectionContent.byteLength,
    })
    .from(collectionDocumentVersion)
    .innerJoin(
      collectionContent,
      and(
        eq(
          collectionContent.collectionId,
          collectionDocumentVersion.collectionId,
        ),
        eq(collectionContent.digest, collectionDocumentVersion.bodySha256),
      ),
    )
    .where(
      and(
        liveAt(input.ref),
        path === undefined
          ? undefined
          : eq(collectionDocumentVersion.path, path),
        pathPrefix === undefined
          ? undefined
          : sql`starts_with(${collectionDocumentVersion.path}, ${pathPrefix})`,
        afterPath === undefined
          ? undefined
          : gt(collectionDocumentVersion.path, afterPath),
      ),
    )
    .orderBy(asc(collectionDocumentVersion.path))
    .limit(limit + 1);
  const documents = rows.slice(0, limit);
  const last = documents[documents.length - 1];
  return rows.length > limit && last !== undefined
    ? { kind: 'ok', documents, nextAfterPath: last.path }
    : { kind: 'ok', documents };
}

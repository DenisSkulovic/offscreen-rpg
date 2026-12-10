import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { collectionDocumentVersion, collectionEdition } from '../db/tables.js';
import { NOT_AVAILABLE, type NotAvailable } from '../operations.js';
import { MAX_PAGE, type EditionRef } from './read.js';

/** One document version on either side of an edition boundary. */
export interface VersionAt {
  readonly versionId: string;
  readonly path: string;
}

/** A document whose version ended, started or was replaced at an edition. */
export interface EditionChange {
  readonly documentId: string;
  /** The version that ended at the edition; null for a document added there. */
  readonly before: VersionAt | null;
  /** The version that started at the edition; null for a document removed there. */
  readonly after: VersionAt | null;
}

/**
 * The documents changed by `ref.edition` against the edition before it, in document-id order
 * after `afterDocumentId`, at most `limit` (1 to 100; ask one more than a page to learn
 * whether another follows). Ids and paths only. Runs in the caller's transaction, which has
 * authorized the read; `not-available` when either edition does not exist.
 */
export async function readEditionChanges(
  tx: Tx,
  ref: EditionRef,
  page: {
    readonly afterDocumentId?: string | undefined;
    readonly limit: number;
  },
): Promise<
  { readonly kind: 'ok'; readonly changes: EditionChange[] } | NotAvailable
> {
  if (!(await withPredecessor(tx, ref))) {
    return NOT_AVAILABLE;
  }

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
  const rows = await tx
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
      page.afterDocumentId === undefined
        ? undefined
        : gt(documentId, sql`${page.afterDocumentId}::uuid`),
    )
    .orderBy(asc(documentId))
    .limit(Math.min(Math.max(Math.floor(page.limit) || 1, 1), MAX_PAGE));
  return {
    kind: 'ok',
    changes: rows.map((row) => ({
      documentId: row.documentId,
      before: versionAt(row.beforeVersionId, row.beforePath),
      after: versionAt(row.afterVersionId, row.afterPath),
    })),
  };
}

/** Whether the edition and the one before it both exist in that collection. */
async function withPredecessor(tx: Tx, ref: EditionRef): Promise<boolean> {
  if (ref.edition < 1) {
    return false;
  }
  const editions = await tx
    .select({ edition: collectionEdition.edition })
    .from(collectionEdition)
    .where(
      and(
        eq(collectionEdition.collectionId, ref.collectionId),
        inArray(collectionEdition.edition, [ref.edition - 1, ref.edition]),
      ),
    );
  return editions.length === 2;
}

const versionAt = (
  versionId: string | null,
  path: string | null,
): VersionAt | null =>
  versionId === null || path === null ? null : { versionId, path };

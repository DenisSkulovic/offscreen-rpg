import { and, desc, eq, gt, isNull, lt, or, asc } from 'drizzle-orm';
import {
  collectionDocumentVersion,
  collectionEdition,
  documentBody,
  documentCollection,
} from '../db/tables.js';
import {
  NOT_AVAILABLE,
  readGrantRole,
  type Actor,
  type Executor,
  type NotAvailable,
} from '../operations.js';
import { sliceUtf16 } from './range.js';

/** The exact immutable pair every ordinary read selects. */
export interface EditionRef {
  readonly collectionId: string;
  readonly edition: number;
}

export const MAX_PAGE = 100;

export interface DocumentSummary {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly title: string;
  readonly mediaType: string;
  readonly labels: readonly string[];
  readonly utf8Bytes: number;
}

/**
 * Ordinary named access: any current member of an ordinary collection may read retained
 * editions; a retired collection is inspectable by owners only. A non-member and a
 * missing collection are indistinguishable. Public access is held.
 */
async function authorizeRead(
  executor: Executor,
  actor: Actor,
  collectionId: string,
): Promise<boolean> {
  const [root] = await executor
    .select({
      mode: documentCollection.mode,
      retiredAt: documentCollection.retiredAt,
    })
    .from(documentCollection)
    .where(eq(documentCollection.id, collectionId));
  if (root === undefined || root.mode !== 'ordinary') return false;
  const role = await readGrantRole(executor, collectionId, actor.userId);
  if (role === undefined) return false;
  return root.retiredAt === null || role === 'owner';
}

export async function editionExists(
  executor: Executor,
  ref: EditionRef,
): Promise<boolean> {
  const [row] = await executor
    .select({ edition: collectionEdition.edition })
    .from(collectionEdition)
    .where(
      and(
        eq(collectionEdition.collectionId, ref.collectionId),
        eq(collectionEdition.edition, ref.edition),
      ),
    );
  return row !== undefined;
}

/** Rows whose half-open interval contains the edition; stable under later closes. */
export const liveAt = (ref: EditionRef) =>
  and(
    eq(collectionDocumentVersion.collectionId, ref.collectionId),
    lt(collectionDocumentVersion.fromEdition, ref.edition + 1),
    or(
      isNull(collectionDocumentVersion.toEdition),
      gt(collectionDocumentVersion.toEdition, ref.edition),
    ),
  );

export async function getCurrentEdition(
  executor: Executor,
  actor: Actor,
  collectionId: string,
): Promise<
  | {
      readonly kind: 'ok';
      readonly edition: number;
      readonly title: string;
      readonly createdAt: string;
    }
  | NotAvailable
> {
  if (!(await authorizeRead(executor, actor, collectionId)))
    return NOT_AVAILABLE;
  const [row] = await executor
    .select({
      edition: collectionEdition.edition,
      title: collectionEdition.title,
      createdAt: collectionEdition.createdAt,
    })
    .from(collectionEdition)
    .where(eq(collectionEdition.collectionId, collectionId))
    .orderBy(desc(collectionEdition.edition))
    .limit(1);
  return row === undefined ? NOT_AVAILABLE : { kind: 'ok', ...row };
}

/** Keyset page over the edition's documents, ordered by path (C collation). */
export async function listDocuments(
  executor: Executor,
  actor: Actor,
  input: { ref: EditionRef; afterPath?: string; limit?: number },
): Promise<
  | {
      readonly kind: 'ok';
      readonly documents: readonly DocumentSummary[];
      readonly nextAfterPath?: string;
    }
  | NotAvailable
> {
  const { ref } = input;
  if (!(await authorizeRead(executor, actor, ref.collectionId)))
    return NOT_AVAILABLE;
  if (!(await editionExists(executor, ref))) return NOT_AVAILABLE;
  const limit = Math.min(Math.max(input.limit ?? MAX_PAGE, 1), MAX_PAGE);

  const rows = await executor
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      utf8Bytes: documentBody.utf8Bytes,
    })
    .from(collectionDocumentVersion)
    .innerJoin(
      documentBody,
      eq(documentBody.sha256, collectionDocumentVersion.bodySha256),
    )
    .where(
      and(
        liveAt(ref),
        input.afterPath === undefined
          ? undefined
          : gt(collectionDocumentVersion.path, input.afterPath),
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

/** Full text, or a UTF-16 code-unit range `[start, end)`; never truncated silently. */
export async function readDocument(
  executor: Executor,
  actor: Actor,
  input: {
    ref: EditionRef;
    documentId: string;
    range?: { start: number; end?: number };
  },
): Promise<
  | (DocumentSummary & {
      readonly kind: 'ok';
      readonly text: string;
      readonly utf16Length: number;
    })
  | { readonly kind: 'invalid-range' }
  | NotAvailable
> {
  const { ref } = input;
  if (!(await authorizeRead(executor, actor, ref.collectionId)))
    return NOT_AVAILABLE;

  const [row] = await executor
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      utf8Bytes: documentBody.utf8Bytes,
      text: documentBody.text,
    })
    .from(collectionDocumentVersion)
    .innerJoin(
      documentBody,
      eq(documentBody.sha256, collectionDocumentVersion.bodySha256),
    )
    .where(
      and(
        liveAt(ref),
        eq(collectionDocumentVersion.documentId, input.documentId),
      ),
    );
  if (row === undefined) return NOT_AVAILABLE;

  const utf16Length = row.text.length;
  const slice =
    input.range === undefined
      ? ({ kind: 'ok', text: row.text } as const)
      : sliceUtf16(row.text, input.range.start, input.range.end);
  if (slice.kind === 'invalid-range') return slice;
  const { documentId, versionId, path, title, mediaType, labels, utf8Bytes } =
    row;
  return {
    kind: 'ok',
    documentId,
    versionId,
    path,
    title,
    mediaType,
    labels,
    utf8Bytes,
    text: slice.text,
    utf16Length,
  };
}

/** A document's retained versions, newest first, keyset on `from_edition`. */
export async function listDocumentHistory(
  executor: Executor,
  actor: Actor,
  input: {
    collectionId: string;
    documentId: string;
    beforeEdition?: number;
    limit?: number;
  },
): Promise<
  | {
      readonly kind: 'ok';
      readonly versions: readonly {
        readonly versionId: string;
        readonly fromEdition: number;
        readonly toEdition: number | null;
        readonly path: string;
        readonly title: string;
      }[];
      readonly nextBeforeEdition?: number;
    }
  | NotAvailable
> {
  if (!(await authorizeRead(executor, actor, input.collectionId)))
    return NOT_AVAILABLE;
  const limit = Math.min(Math.max(input.limit ?? MAX_PAGE, 1), MAX_PAGE);
  const rows = await executor
    .select({
      versionId: collectionDocumentVersion.versionId,
      fromEdition: collectionDocumentVersion.fromEdition,
      toEdition: collectionDocumentVersion.toEdition,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
    })
    .from(collectionDocumentVersion)
    .where(
      and(
        eq(collectionDocumentVersion.collectionId, input.collectionId),
        eq(collectionDocumentVersion.documentId, input.documentId),
        input.beforeEdition === undefined
          ? undefined
          : lt(collectionDocumentVersion.fromEdition, input.beforeEdition),
      ),
    )
    .orderBy(desc(collectionDocumentVersion.fromEdition))
    .limit(limit + 1);
  const versions = rows.slice(0, limit);
  const last = versions[versions.length - 1];
  return rows.length > limit && last !== undefined
    ? { kind: 'ok', versions, nextBeforeEdition: last.fromEdition }
    : { kind: 'ok', versions };
}

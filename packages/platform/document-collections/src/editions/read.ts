import { and, desc, eq, gt, inArray, isNull, lt, or, asc } from 'drizzle-orm';
import {
  collectionDocumentVersion,
  collectionEdition,
  collectionGrant,
  collectionContent,
  documentCollection,
} from '../db/tables.js';
import { NOT_AVAILABLE, type Actor, type NotAvailable } from '../operations.js';
import type { Db, Tx } from '@offscreen/db';
import { readTexts } from '../content/content.js';
import type { ManagerContext } from '../managed/managed.js';
import { sliceUtf16 } from './range.js';
import {
  maskedOut,
  normalizeMaskedIds,
  type MaskRefusal,
} from '../search/mask.js';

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
  executor: Tx,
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
  if (root?.mode !== 'ordinary') {
    return false;
  }
  // FOR SHARE keeps the member row until the read commits: a revocation (which updates
  // or deletes that row) waits for the read, and a revocation committed first is seen.
  const [grant] = await executor
    .select({ role: collectionGrant.role })
    .from(collectionGrant)
    .where(
      and(
        eq(collectionGrant.collectionId, collectionId),
        eq(collectionGrant.userId, actor.userId),
      ),
    )
    .for('share');
  if (grant === undefined) {
    return false;
  }
  return root.retiredAt === null || grant.role === 'owner';
}

/**
 * One ordinary read = one read-committed transaction whose first act is the shared
 * member-row lock. A caller already holding a transaction may pass it.
 */
export function readTransaction<T>(
  executor: Db | Tx,
  read: (tx: Tx) => Promise<T>,
): Promise<T> {
  return 'rollback' in executor
    ? read(executor)
    : executor.transaction((tx) => read(tx));
}

export async function editionExists(
  executor: Db | Tx,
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

export function getCurrentEdition(
  executor: Db | Tx,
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
  return readTransaction(executor, async (tx) => {
    if (!(await authorizeRead(tx, actor, collectionId))) {
      return NOT_AVAILABLE;
    }
    const [row] = await tx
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
  });
}

/**
 * A trusted consumer's read of a managed collection's current edition, in its own
 * transaction (DC-98). Only the holder of the collection's manager scope is answered; an
 * ordinary, missing or foreign-scope collection is `not-available`.
 */
export async function getManagedEdition(
  tx: Tx,
  manager: ManagerContext,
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
  const [root] = await tx
    .select({
      mode: documentCollection.mode,
      managerScopeId: documentCollection.managerScopeId,
    })
    .from(documentCollection)
    .where(eq(documentCollection.id, collectionId));
  if (root?.mode !== 'managed' || root.managerScopeId !== manager.scopeId) {
    return NOT_AVAILABLE;
  }
  const [row] = await tx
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

interface DocumentPage {
  readonly kind: 'ok';
  readonly documents: readonly DocumentSummary[];
  readonly nextAfterPath?: string;
}

/** The shared keyset query behind both listing entry points. */
async function pageDocuments(
  tx: Tx,
  ref: EditionRef,
  afterPath: string | undefined,
  requested: number | undefined,
  excluded: ReadonlySet<string>,
): Promise<DocumentPage> {
  const limit = Math.min(Math.max(requested ?? MAX_PAGE, 1), MAX_PAGE);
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
        liveAt(ref),
        maskedOut(collectionDocumentVersion.documentId, excluded),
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

type DocumentRead =
  | (DocumentSummary & {
      readonly kind: 'ok';
      readonly text: string;
      readonly utf16Length: number;
    })
  | { readonly kind: 'invalid-range' }
  | NotAvailable;

/** The shared live-row read behind both document entry points; `versionId` pins the version. */
async function readLive(
  tx: Tx,
  ref: EditionRef,
  documentId: string,
  versionId: string | undefined,
  range: { start: number; end?: number } | undefined,
): Promise<DocumentRead> {
  const [row] = await tx
    .select({
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      title: collectionDocumentVersion.title,
      mediaType: collectionDocumentVersion.mediaType,
      labels: collectionDocumentVersion.labels,
      utf8Bytes: collectionContent.byteLength,
      digest: collectionDocumentVersion.bodySha256,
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
        liveAt(ref),
        eq(collectionDocumentVersion.documentId, documentId),
        versionId === undefined
          ? undefined
          : eq(collectionDocumentVersion.versionId, versionId),
      ),
    );
  if (row === undefined) {
    return NOT_AVAILABLE;
  }

  const text = (await readTexts(tx, ref.collectionId, [row.digest])).get(
    row.digest,
  );
  if (text === undefined) {
    throw new Error('document text is missing');
  }
  const utf16Length = text.length;
  const slice =
    range === undefined
      ? ({ kind: 'ok', text } as const)
      : sliceUtf16(text, range.start, range.end);
  if (slice.kind === 'invalid-range') {
    return slice;
  }
  const { path, title, mediaType, labels, utf8Bytes } = row;
  return {
    kind: 'ok',
    documentId: row.documentId,
    versionId: row.versionId,
    path,
    title,
    mediaType,
    labels,
    utf8Bytes,
    text: slice.text,
    utf16Length,
  };
}

/** Keyset page over the edition's documents, ordered by path (C collation). */
export function listDocuments(
  executor: Db | Tx,
  actor: Actor,
  input: { ref: EditionRef; afterPath?: string; limit?: number },
): Promise<DocumentPage | NotAvailable> {
  return readTransaction(executor, async (tx) => {
    const { ref } = input;
    if (!(await authorizeRead(tx, actor, ref.collectionId))) {
      return NOT_AVAILABLE;
    }
    if (!(await editionExists(tx, ref))) {
      return NOT_AVAILABLE;
    }
    return pageDocuments(tx, ref, input.afterPath, input.limit, new Set());
  });
}

/** Full text, or a UTF-16 code-unit range `[start, end)`; never truncated silently. */
export function readDocument(
  executor: Db | Tx,
  actor: Actor,
  input: {
    ref: EditionRef;
    documentId: string;
    versionId?: string;
    range?: { start: number; end?: number };
  },
): Promise<DocumentRead> {
  return readTransaction(executor, async (tx) => {
    const { ref } = input;
    if (!(await authorizeRead(tx, actor, ref.collectionId))) {
      return NOT_AVAILABLE;
    }
    if (!(await editionExists(tx, ref))) {
      return NOT_AVAILABLE;
    }
    return readLive(tx, ref, input.documentId, input.versionId, input.range);
  });
}

/**
 * Exact reads for trusted composition (archive, writer): run in the caller's transaction
 * after its own `authorize(tx)`, mode-agnostic (managed roots allowed), never falling back
 * to the latest edition. A missing or corrupt body throws `CorruptContentError`.
 */
export type ExactAuthorize = (tx: Tx) => Promise<void>;

export async function readDocumentAt(
  tx: Tx,
  input: {
    ref: EditionRef;
    documentId: string;
    versionId?: string;
    range?: { start: number; end?: number };
    authorize: ExactAuthorize;
  },
): Promise<DocumentRead> {
  await input.authorize(tx);
  if (!(await editionExists(tx, input.ref))) {
    return NOT_AVAILABLE;
  }
  return readLive(
    tx,
    input.ref,
    input.documentId,
    input.versionId,
    input.range,
  );
}

export async function listDocumentsAt(
  tx: Tx,
  input: {
    ref: EditionRef;
    afterPath?: string;
    limit?: number;
    /** Documents to leave out before paging (DC-100); at most MAX_MASKED_DOCUMENTS. */
    maskedDocumentIds?: ReadonlySet<string>;
    authorize: ExactAuthorize;
  },
): Promise<
  | DocumentPage
  | NotAvailable
  | { readonly kind: 'invalid-query'; readonly reason: MaskRefusal }
> {
  const masked = normalizeMaskedIds(input.maskedDocumentIds);
  if (!masked.ok) {
    return { kind: 'invalid-query', reason: masked.reason };
  }
  await input.authorize(tx);
  if (!(await editionExists(tx, input.ref))) {
    return NOT_AVAILABLE;
  }
  return pageDocuments(tx, input.ref, input.afterPath, input.limit, masked.ids);
}

/** A document's retained versions, newest first, keyset on `from_edition`. */
export function listDocumentHistory(
  executor: Db | Tx,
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
  return readTransaction(executor, async (tx) => {
    if (!(await authorizeRead(tx, actor, input.collectionId))) {
      return NOT_AVAILABLE;
    }
    const limit = Math.min(Math.max(input.limit ?? MAX_PAGE, 1), MAX_PAGE);
    const rows = await tx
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
    // A first page with no version: the document is not in this collection (DC-42).
    if (rows.length === 0 && input.beforeEdition === undefined) {
      return NOT_AVAILABLE;
    }
    const versions = rows.slice(0, limit);
    const last = versions[versions.length - 1];
    return rows.length > limit && last !== undefined
      ? { kind: 'ok', versions, nextBeforeEdition: last.fromEdition }
      : { kind: 'ok', versions };
  });
}

/** At most this many versions per metadata lookup (the overlay mask bound). */
const MAX_METADATA_VERSIONS = 5000;

/** A document and the exact version of it the caller recorded. */
export interface VersionOfDocument {
  readonly documentId: string;
  readonly versionId: string;
}

/** The metadata of one exact document version. */
export interface PinnedMetadata {
  readonly versionId: string;
  readonly title: string;
  readonly labels: string[];
}

/**
 * Title and labels of each given document version that is live at `ref`, keyed by document
 * id and carrying the version id it resolved, so a caller confirms the exact pair it asked
 * for. A pair whose version is missing, belongs to another document or is not live at that
 * exact edition of that collection is absent: the caller decides what an absent pair means.
 * Nothing outside `ref` is read. Runs in the caller's transaction, which has authorized it.
 */
export async function readVersionMetadata(
  tx: Tx,
  ref: EditionRef,
  pairs: readonly VersionOfDocument[],
): Promise<Map<string, PinnedMetadata>> {
  if (pairs.length > MAX_METADATA_VERSIONS) {
    throw new RangeError(
      `readVersionMetadata: more than ${String(MAX_METADATA_VERSIONS)} versions`,
    );
  }
  if (pairs.length === 0) {
    return new Map();
  }
  const key = (p: VersionOfDocument) => `${p.documentId}/${p.versionId}`;
  const wanted = new Set(pairs.map(key));
  const rows = await tx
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
        inArray(collectionDocumentVersion.versionId, [
          ...new Set(pairs.map((p) => p.versionId)),
        ]),
      ),
    );
  return new Map(
    rows
      .filter((row) => wanted.has(key(row)))
      .map((row) => [
        row.documentId,
        { versionId: row.versionId, title: row.title, labels: row.labels },
      ]),
  );
}

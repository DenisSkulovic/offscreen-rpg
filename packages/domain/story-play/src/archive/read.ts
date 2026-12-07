import { and, asc, desc, eq, gt, gte, lt, lte } from 'drizzle-orm';
import {
  decodePathCursor,
  documentHistory,
  encodePathCursor,
  listDocumentsAt,
  readDocumentAt,
  windowUtf16,
  type Actor,
  type DocumentSummary,
  type EditionRef,
} from '@offscreen/document-collections';
import { requireCurrentParticipant } from '@offscreen/stories';
import { story } from '@offscreen/stories/db';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import { storyPublication, storyPublicationDocument } from '../db/tables.js';

/**
 * Archive reads (WVW-08 CHANGE item 5). Every read runs `requireCurrentParticipant(read)`
 * as its first statement in its transaction (a non-member and a removed member get
 * `AuthorityDenied` before any publication or content row is read), then resolves exact
 * identities at the publication's edition through the Collections exact reads. Working
 * state, scratch, drafts, receipts and adopted sources are never read here, and there is
 * no latest-version fallback and no spoiler parameter.
 */

export const ARCHIVE_PAGE = 20;

export type NotAvailable = { readonly kind: 'not-available' };
const NOT_AVAILABLE: NotAvailable = { kind: 'not-available' };

const uuid = z.uuid();
const page = z.number().int().min(1).max(ARCHIVE_PAGE).optional();
const readArchiveInput = z.strictObject({
  storyId: uuid,
  publicationId: uuid.optional(),
  afterSequence: z.number().int().min(0).optional(),
  limit: page,
});
const entryInput = z.strictObject({
  storyId: uuid,
  sequence: z.number().int().min(1),
});
const documentsInput = z.strictObject({
  storyId: uuid,
  publicationId: uuid.optional(),
  cursor: z.string().min(1).max(4096).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
const documentInput = z.strictObject({
  storyId: uuid,
  publicationId: uuid,
  documentId: uuid,
  versionId: uuid,
  range: z
    .strictObject({
      start: z.number().int().min(0),
      end: z.number().int().min(0).optional(),
    })
    .optional(),
});
const historyInput = z.strictObject({
  storyId: uuid,
  publicationId: uuid,
  documentId: uuid,
  beforeEdition: z.number().int().min(1).optional(),
  limit: page,
});

export interface ArchivePassage {
  readonly documentId: string;
  readonly versionId: string;
  /** `null` when the body is erased or unreadable (not available). */
  readonly text: string | null;
}

export interface ArchiveEntry {
  readonly publicationId: string;
  readonly sequence: number;
  readonly kind: 'foundation' | 'passage';
  readonly provenance: 'generated' | 'authored';
  /** `null` exactly for the foundation. */
  readonly passageOrdinal: number | null;
  readonly collectionEdition: number;
  readonly passage: ArchivePassage | null;
  readonly offeredIntentions: unknown;
}

type Row = typeof storyPublication.$inferSelect;

/** Pure shaping of a publication row; the foundation carries no passage or intentions. */
export function entryOf(
  row: Row,
  passage: ArchivePassage | null,
): ArchiveEntry {
  return {
    publicationId: row.id,
    sequence: row.sequence,
    kind: row.kind as ArchiveEntry['kind'],
    provenance: row.provenance as ArchiveEntry['provenance'],
    passageOrdinal: row.passageOrdinal,
    collectionEdition: row.collectionEdition,
    passage,
    offeredIntentions: row.offeredIntentions,
  };
}

async function managedCollectionOf(
  tx: Tx,
  storyId: string,
): Promise<string | undefined> {
  const [root] = await tx
    .select({ id: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  return root?.id;
}

/** The read-capability gate; the authorization step handed to the exact reads. */
async function authorizeRead(tx: Tx, storyId: string, userId: string) {
  await requireCurrentParticipant(tx, { storyId, userId, capability: 'read' });
}

async function publicationById(tx: Tx, storyId: string, id: string) {
  const [row] = await tx
    .select()
    .from(storyPublication)
    .where(
      and(eq(storyPublication.storyId, storyId), eq(storyPublication.id, id)),
    );
  return row;
}

async function passageOf(
  tx: Tx,
  collectionId: string,
  userId: string,
  storyId: string,
  row: Row,
): Promise<ArchivePassage | null> {
  if (row.passageDocumentId === null || row.passageVersionId === null)
    return null;
  const read = await readDocumentAt(tx, {
    ref: { collectionId, edition: row.collectionEdition },
    documentId: row.passageDocumentId,
    versionId: row.passageVersionId,
    authorize: (t) => authorizeRead(t, storyId, userId),
  });
  return {
    documentId: row.passageDocumentId,
    versionId: row.passageVersionId,
    text: read.kind === 'ok' ? read.text : null,
  };
}

/**
 * Publications in sequence order up to `publicationId` (default: all), with the foundation
 * labelled by `kind`, passages with ordinal, provenance and body, and offered intentions.
 * Keyset on the immutable `sequence`.
 */
export async function readArchive(
  db: Db,
  actor: Actor,
  input: {
    storyId: string;
    publicationId?: string;
    afterSequence?: number;
    limit?: number;
  },
): Promise<
  | {
      readonly kind: 'ok';
      readonly publications: readonly ArchiveEntry[];
      readonly nextAfterSequence?: number;
    }
  | NotAvailable
> {
  const { storyId, publicationId, afterSequence, limit } =
    readArchiveInput.parse(input);
  const size = limit ?? ARCHIVE_PAGE;
  return db.transaction(async (tx) => {
    await authorizeRead(tx, storyId, actor.userId);
    const collectionId = await managedCollectionOf(tx, storyId);
    if (collectionId === undefined) return NOT_AVAILABLE;
    let ceiling: number | undefined;
    if (publicationId !== undefined) {
      const bound = await publicationById(tx, storyId, publicationId);
      if (bound === undefined) return NOT_AVAILABLE;
      ceiling = bound.sequence;
    }
    const rows = await tx
      .select()
      .from(storyPublication)
      .where(
        and(
          eq(storyPublication.storyId, storyId),
          afterSequence === undefined
            ? undefined
            : gt(storyPublication.sequence, afterSequence),
          ceiling === undefined
            ? undefined
            : lte(storyPublication.sequence, ceiling),
        ),
      )
      .orderBy(asc(storyPublication.sequence))
      .limit(size + 1);
    const pageRows = rows.slice(0, size);
    const publications: ArchiveEntry[] = [];
    for (const row of pageRows)
      publications.push(
        entryOf(
          row,
          await passageOf(tx, collectionId, actor.userId, storyId, row),
        ),
      );
    const last = pageRows[pageRows.length - 1];
    return rows.length > size && last !== undefined
      ? { kind: 'ok', publications, nextAfterSequence: last.sequence }
      : { kind: 'ok', publications };
  });
}

/**
 * One publication by sequence: its entry and the exact documents it kept at its edition
 * (path-ordered summaries). The edition is the publication's, never the latest.
 */
export async function readArchiveEntry(
  db: Db,
  actor: Actor,
  input: { storyId: string; sequence: number },
): Promise<
  | {
      readonly kind: 'ok';
      readonly publication: ArchiveEntry;
      readonly documents: readonly DocumentSummary[];
    }
  | NotAvailable
> {
  const { storyId, sequence } = entryInput.parse(input);
  return db.transaction(async (tx) => {
    await authorizeRead(tx, storyId, actor.userId);
    const collectionId = await managedCollectionOf(tx, storyId);
    if (collectionId === undefined) return NOT_AVAILABLE;
    const [row] = await tx
      .select()
      .from(storyPublication)
      .where(
        and(
          eq(storyPublication.storyId, storyId),
          eq(storyPublication.sequence, sequence),
        ),
      );
    if (row === undefined) return NOT_AVAILABLE;
    const kept = await tx
      .select({ documentId: storyPublicationDocument.documentId })
      .from(storyPublicationDocument)
      .where(eq(storyPublicationDocument.publicationId, row.id));
    const keptIds = new Set(kept.map((k) => k.documentId));
    const documents: DocumentSummary[] = [];
    let afterPath: string | undefined;
    for (;;) {
      const listed = await listDocumentsAt(tx, {
        ref: { collectionId, edition: row.collectionEdition },
        ...(afterPath === undefined ? {} : { afterPath }),
        authorize: (t) => authorizeRead(t, storyId, actor.userId),
      });
      if (listed.kind !== 'ok') return NOT_AVAILABLE;
      documents.push(
        ...listed.documents.filter((d) => keptIds.has(d.documentId)),
      );
      if (listed.nextAfterPath === undefined) break;
      afterPath = listed.nextAfterPath;
    }
    return {
      kind: 'ok',
      publication: entryOf(
        row,
        await passageOf(tx, collectionId, actor.userId, storyId, row),
      ),
      documents,
    };
  });
}

/**
 * Every committed document at one publication's edition, path-ordered (PLIB §3). Without a
 * `publicationId` the latest publication is resolved once; the answer names it, and the
 * cursor is bound to it, so later pages must name it too.
 */
export async function readArchiveDocuments(
  db: Db,
  actor: Actor,
  input: {
    storyId: string;
    publicationId?: string | undefined;
    cursor?: string | undefined;
    limit?: number | undefined;
  },
): Promise<
  | {
      readonly kind: 'ok';
      readonly publicationId: string;
      readonly edition: number;
      readonly items: readonly DocumentSummary[];
      readonly nextCursor?: string;
    }
  | { readonly kind: 'invalid-cursor' }
  | NotAvailable
> {
  const { storyId, publicationId, cursor, limit } = documentsInput.parse(input);
  return db.transaction(async (tx) => {
    await authorizeRead(tx, storyId, actor.userId);
    const collectionId = await managedCollectionOf(tx, storyId);
    if (collectionId === undefined) return NOT_AVAILABLE;
    const [row] =
      publicationId === undefined
        ? await tx
            .select()
            .from(storyPublication)
            .where(eq(storyPublication.storyId, storyId))
            .orderBy(desc(storyPublication.sequence))
            .limit(1)
        : [await publicationById(tx, storyId, publicationId)];
    if (row === undefined) return NOT_AVAILABLE;
    const view = [storyId, row.id, row.collectionEdition];
    let afterPath: string | undefined;
    if (cursor !== undefined) {
      afterPath = decodePathCursor(view, cursor);
      if (afterPath === undefined) return { kind: 'invalid-cursor' };
    }
    const listed = await listDocumentsAt(tx, {
      ref: { collectionId, edition: row.collectionEdition },
      ...(afterPath === undefined ? {} : { afterPath }),
      ...(limit === undefined ? {} : { limit }),
      authorize: (t) => authorizeRead(t, storyId, actor.userId),
    });
    if (listed.kind !== 'ok') return NOT_AVAILABLE;
    return {
      kind: 'ok',
      publicationId: row.id,
      edition: row.collectionEdition,
      items: listed.documents,
      ...(listed.nextAfterPath === undefined
        ? {}
        : { nextCursor: encodePathCursor(view, listed.nextAfterPath) }),
    };
  });
}

/** A bounded range of an exact document version at the publication's edition; no latest fallback. */
export async function readArchiveDocument(
  db: Db,
  actor: Actor,
  input: {
    storyId: string;
    publicationId: string;
    documentId: string;
    versionId: string;
    range?: { start: number; end?: number };
  },
) {
  const parsed = documentInput.parse(input);
  return db.transaction(async (tx) => {
    await authorizeRead(tx, parsed.storyId, actor.userId);
    const scope = await scopeOf(tx, parsed.storyId, parsed.publicationId);
    if (scope === undefined) return NOT_AVAILABLE;
    const read = await readDocumentAt(tx, {
      ref: scope,
      documentId: parsed.documentId,
      versionId: parsed.versionId,
      authorize: (t) => authorizeRead(t, parsed.storyId, actor.userId),
    });
    if (read.kind !== 'ok') return read;
    const window = windowUtf16(
      read.text,
      parsed.range?.start,
      parsed.range?.end,
    );
    if (window.kind !== 'ok') return window;
    return {
      ...window,
      publicationId: parsed.publicationId,
      edition: scope.edition,
      documentId: read.documentId,
      versionId: read.versionId,
      path: read.path,
    };
  });
}

/**
 * Retained versions of one document at or before the publication's edition, newest first,
 * each with the first publication that shows it. A version no publication shows is omitted.
 */
export async function readDocumentHistory(
  db: Db,
  actor: Actor,
  input: {
    storyId: string;
    publicationId: string;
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
        readonly publicationId: string;
      }[];
      readonly nextBeforeEdition?: number;
    }
  | { readonly kind: 'invalid-cursor' }
  | NotAvailable
> {
  const parsed = historyInput.parse(input);
  const scope = await db.transaction(async (tx) => {
    await authorizeRead(tx, parsed.storyId, actor.userId);
    return scopeOf(tx, parsed.storyId, parsed.publicationId);
  });
  if (scope === undefined) return NOT_AVAILABLE;
  // The history transaction re-checks the member row before it reads a version row.
  const history = await documentHistory(db, scope, parsed.documentId, {
    authorize: (tx) => authorizeRead(tx, parsed.storyId, actor.userId),
    beforeEdition: parsed.beforeEdition,
    limit: parsed.limit ?? ARCHIVE_PAGE,
  });
  // No mask is passed, so the query cannot be refused as invalid.
  if (history.kind === 'invalid-query')
    throw new Error('unexpected masked query');
  if (history.kind !== 'ok') return history;
  // A document with no version at all is the same answer as a missing publication.
  if (history.versions.length === 0 && parsed.beforeEdition === undefined)
    return NOT_AVAILABLE;
  return db.transaction(async (tx) => {
    await authorizeRead(tx, parsed.storyId, actor.userId);
    const versions = [];
    for (const version of history.versions) {
      const [shown] = await tx
        .select({ id: storyPublication.id })
        .from(storyPublication)
        .where(
          and(
            eq(storyPublication.storyId, parsed.storyId),
            gte(storyPublication.collectionEdition, version.fromEdition),
            lte(storyPublication.collectionEdition, scope.edition),
            version.toEdition === null
              ? undefined
              : lt(storyPublication.collectionEdition, version.toEdition),
          ),
        )
        .orderBy(asc(storyPublication.sequence))
        .limit(1);
      if (shown !== undefined)
        versions.push({ ...version, publicationId: shown.id });
    }
    return { ...history, versions };
  });
}

async function scopeOf(
  tx: Tx,
  storyId: string,
  publicationId: string,
): Promise<EditionRef | undefined> {
  const collectionId = await managedCollectionOf(tx, storyId);
  if (collectionId === undefined) return undefined;
  const row = await publicationById(tx, storyId, publicationId);
  return row === undefined
    ? undefined
    : { collectionId, edition: row.collectionEdition };
}

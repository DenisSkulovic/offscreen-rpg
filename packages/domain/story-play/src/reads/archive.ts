import { and, asc, desc, eq, gte, lt, lte } from 'drizzle-orm';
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
import { CorruptContentError } from '@offscreen/text-versioning';
import { StoryReadRefusal } from './publications.js';
import { storyPublication } from '../db/tables/index.js';

/**
 * Archive reads (WVW-08 CHANGE item 5). Every read runs `requireCurrentParticipant(read)`
 * as its first statement in its transaction (a non-member and a removed member get
 * `AuthorityDenied` before any publication or content row is read), then resolves exact
 * identities at the publication's edition through the Collections exact reads. Working
 * state, scratch, drafts, receipts and adopted sources are never read here, and there is
 * no latest-version fallback and no spoiler parameter.
 */

export const ARCHIVE_PAGE = 20;

export interface NotAvailable { readonly kind: 'not-available' }
const NOT_AVAILABLE: NotAvailable = { kind: 'not-available' };

type ArchiveDocumentRead =
  | NotAvailable
  | { readonly kind: 'invalid-cursor' | 'invalid-range' }
  | {
      readonly kind: 'ok';
      readonly text: string;
      readonly publicationId: string;
      readonly edition: number;
      readonly documentId: string;
      readonly versionId: string;
      readonly path: string;
      readonly start: number;
      readonly end: number;
      readonly nextStart?: number;
    };

const uuid = z.uuid();
const page = z.number().int().min(1).max(ARCHIVE_PAGE).optional();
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
    if (collectionId === undefined) {
      return NOT_AVAILABLE;
    }
    const [row] =
      publicationId === undefined
        ? await tx
            .select()
            .from(storyPublication)
            .where(eq(storyPublication.storyId, storyId))
            .orderBy(desc(storyPublication.sequence))
            .limit(1)
        : [await publicationById(tx, storyId, publicationId)];
    if (row === undefined) {
      return NOT_AVAILABLE;
    }
    const view = [storyId, row.id, row.collectionEdition];
    let afterPath: string | undefined;
    if (cursor !== undefined) {
      afterPath = decodePathCursor(view, cursor);
      if (afterPath === undefined) {
        return { kind: 'invalid-cursor' };
      }
    }
    const listed = await listDocumentsAt(tx, {
      ref: { collectionId, edition: row.collectionEdition },
      ...(afterPath === undefined ? {} : { afterPath }),
      ...(limit === undefined ? {} : { limit }),
      authorize: (t) => authorizeRead(t, storyId, actor.userId),
    });
    if (listed.kind !== 'ok') {
      return NOT_AVAILABLE;
    }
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
): Promise<ArchiveDocumentRead> {
  const parsed = documentInput.parse(input);
  return db.transaction(async (tx): Promise<ArchiveDocumentRead> => {
    await authorizeRead(tx, parsed.storyId, actor.userId);
    const scope = await scopeOf(tx, parsed.storyId, parsed.publicationId);
    if (scope === undefined) {
      return NOT_AVAILABLE;
    }
    const read = await readDocumentAt(tx, {
      ref: scope,
      documentId: parsed.documentId,
      versionId: parsed.versionId,
      authorize: (t) => authorizeRead(t, parsed.storyId, actor.userId),
    }).catch((error: unknown) => {
      // A corrupt body is a content failure, never not-available (DC-76).
      throw error instanceof CorruptContentError
        ? new StoryReadRefusal('content_unavailable')
        : error;
    });
    if (read.kind !== 'ok') {
      return read;
    }
    const window = windowUtf16(
      read.text,
      parsed.range?.start,
      parsed.range?.end,
    );
    if (window.kind !== 'ok') {
      return window;
    }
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
  if (scope === undefined) {
    return NOT_AVAILABLE;
  }
  // The history transaction re-checks the member row before it reads a version row.
  const history = await documentHistory(db, scope, parsed.documentId, {
    authorize: (tx) => authorizeRead(tx, parsed.storyId, actor.userId),
    beforeEdition: parsed.beforeEdition,
    limit: parsed.limit ?? ARCHIVE_PAGE,
  });
  // No mask is passed, so the query cannot be refused as invalid.
  if (history.kind === 'invalid-query') {
    throw new Error('unexpected masked query');
  }
  if (history.kind !== 'ok') {
    return history;
  }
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
      if (shown !== undefined) {
        versions.push({ ...version, publicationId: shown.id });
      }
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
  if (collectionId === undefined) {
    return undefined;
  }
  const row = await publicationById(tx, storyId, publicationId);
  return row === undefined
    ? undefined
    : { collectionId, edition: row.collectionEdition };
}

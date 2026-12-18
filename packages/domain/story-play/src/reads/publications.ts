import { and, desc, eq, lt } from 'drizzle-orm';
import { readDocumentAt, type Actor } from '@offscreen/document-collections';
import { requireCurrentParticipant } from '@offscreen/stories';
import { story } from '@offscreen/stories/db';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import { storyPublication } from '../db/tables/index.js';
import {
  PUBLICATIONS_PAGE_MAX,
  publicationSequenceSchema,
  publicationsQuerySchema,
  type Publication,
  type PublicationPage,
} from '../schemas/publications.js';
import { offeredIntentionsSchema } from '../publication/proposal.js';

/*
 * The Journal reads (FSX §4): committed passages only, never the foundation, and nothing of a
 * publication beyond the player DTO (an intention's private `intent` stays here).
 * `requireCurrentParticipant(read)` is the first statement, so a foreign and a missing story
 * give the same `AuthorityDenied`.
 */

/** A published body that cannot be served; the host maps `code` to its 503 refusal. */
export class StoryReadRefusal extends Error {
  constructor(readonly code: 'content_unavailable' | 'content_busy') {
    super(code);
    this.name = 'StoryReadRefusal';
  }
}

type PassageRead = Awaited<ReturnType<typeof readDocumentAt>>;

/** The exact published text, or the content refusal: never a substitute or an empty passage. */
export async function passageText(
  read: () => Promise<PassageRead>,
): Promise<string> {
  let result: PassageRead;
  try {
    result = await read();
  } catch (error) {
    if (error instanceof CodecBusyError) {
      throw new StoryReadRefusal('content_busy');
    }
    if (error instanceof CorruptContentError) {
      throw new StoryReadRefusal('content_unavailable');
    }
    throw error;
  }
  if (result.kind !== 'ok') {
    throw new StoryReadRefusal('content_unavailable');
  }
  return result.text;
}

/** Blank-line separated blocks of the passage; each keeps its text as published. */
export function paragraphsOf(
  publicationId: string,
  text: string,
): Publication['paragraphs'] {
  return text
    .split(/\r?\n(?:[ \t]*\r?\n)+/)
    .map((block) => block.replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, ''))
    .filter((block) => block.trim() !== '')
    .map((block, index) => ({
      id: `${publicationId}:${String(index + 1)}`,
      text: block,
    }));
}

type Row = typeof storyPublication.$inferSelect;

export function publicationOf(
  row: Pick<Row, 'id' | 'sequence' | 'passageOrdinal' | 'offeredIntentions'>,
  text: string,
): Publication {
  if (row.passageOrdinal === null) {
    throw new Error('passage publication without ordinal');
  }
  return {
    id: row.id,
    sequence: row.sequence,
    passageOrdinal: row.passageOrdinal,
    paragraphs: paragraphsOf(row.id, text),
    offeredIntentions: offeredIntentionsSchema
      .parse(row.offeredIntentions)
      .map(({ label }, ordinal) => ({ ordinal, label })),
  };
}

const cursorSchema = z.tuple([z.uuid(), z.int().min(1).max(2_147_483_647)]);

export function encodePublicationCursor(
  storyId: string,
  sequence: number,
): string {
  return Buffer.from(JSON.stringify([storyId, sequence]), 'utf8').toString(
    'base64url',
  );
}

/** `undefined` for any malformed cursor and for a cursor of another story. */
export function decodePublicationCursor(
  storyId: string,
  cursor: string,
): number | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(value);
  return parsed.success && parsed.data[0] === storyId
    ? parsed.data[1]
    : undefined;
}

/**
 * Authorizes, then returns the reader of this story's passage bodies. A REPEATABLE READ
 * snapshot passes `readCurrentParticipant`: a row lock there fails on any concurrent
 * member write.
 */
export async function openStory(
  tx: Tx,
  storyId: string,
  userId: string,
  check: typeof requireCurrentParticipant = requireCurrentParticipant,
) {
  const authorize = async (t: Tx) => {
    await check(t, {
      storyId,
      userId,
      capability: 'read',
    });
  };
  await authorize(tx);
  const [root] = await tx
    .select({ collectionId: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  if (root === undefined) {
    throw new Error('story root missing for authorized member');
  }
  const { collectionId } = root;
  return async (row: Row): Promise<Publication> => {
    const { passageDocumentId: documentId, passageVersionId: versionId } = row;
    if (documentId === null || versionId === null) {
      throw new StoryReadRefusal('content_unavailable');
    }
    return publicationOf(
      row,
      await passageText(() =>
        readDocumentAt(tx, {
          ref: { collectionId, edition: row.collectionEdition },
          documentId,
          versionId,
          authorize,
        }),
      ),
    );
  };
}

const passagesOf = (storyId: string) =>
  and(
    eq(storyPublication.storyId, storyId),
    eq(storyPublication.kind, 'passage'),
  );

const listInput = publicationsQuerySchema.extend({ storyId: z.uuid() });
const oneInput = z.strictObject({
  storyId: z.uuid(),
  sequence: publicationSequenceSchema,
});

export type ListPublicationsResult =
  | ({ readonly kind: 'ok' } & PublicationPage)
  | { readonly kind: 'invalid-cursor' };

/** Newest first, keyset on the immutable `sequence`. */
export async function listPublications(
  db: Db,
  actor: Actor,
  input: {
    storyId: string;
    cursor?: string | undefined;
    limit?: number | undefined;
  },
): Promise<ListPublicationsResult> {
  const { storyId, cursor, limit } = listInput.parse(input);
  const size = limit ?? PUBLICATIONS_PAGE_MAX;
  return db.transaction(async (tx) => {
    const publication = await openStory(tx, storyId, actor.userId);
    let before: number | undefined;
    if (cursor !== undefined) {
      before = decodePublicationCursor(storyId, cursor);
      if (before === undefined) {
        return { kind: 'invalid-cursor' };
      }
    }
    const rows = await tx
      .select()
      .from(storyPublication)
      .where(
        and(
          passagesOf(storyId),
          before === undefined
            ? undefined
            : lt(storyPublication.sequence, before),
        ),
      )
      .orderBy(desc(storyPublication.sequence))
      .limit(size + 1);
    const pageRows = rows.slice(0, size);
    const publications: Publication[] = [];
    for (const row of pageRows) {
      publications.push(await publication(row));
    }
    const last = pageRows[pageRows.length - 1];
    return rows.length > size && last !== undefined
      ? {
          kind: 'ok',
          publications,
          nextCursor: encodePublicationCursor(storyId, last.sequence),
        }
      : { kind: 'ok', publications };
  });
}

/** One historical passage by sequence; the foundation's sequence is not available. */
export async function readPublication(
  db: Db,
  actor: Actor,
  input: { storyId: string; sequence: number },
): Promise<
  | { readonly kind: 'ok'; readonly publication: Publication }
  | { readonly kind: 'not-available' }
> {
  const { storyId, sequence } = oneInput.parse(input);
  return db.transaction(async (tx) => {
    const publication = await openStory(tx, storyId, actor.userId);
    const [row] = await tx
      .select()
      .from(storyPublication)
      .where(and(passagesOf(storyId), eq(storyPublication.sequence, sequence)));
    return row === undefined
      ? { kind: 'not-available' }
      : { kind: 'ok', publication: await publication(row) };
  });
}

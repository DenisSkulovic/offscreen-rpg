import { createHash } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import { story, storyMember } from '../db/tables.js';
import {
  listStoriesQuerySchema,
  STORY_LIST_LIMITS,
  UNTITLED_STORY_TITLE,
  type MemberStoryPage,
} from '../schemas.js';
import { actorSchema } from './schemas.js';

export type ListMemberStoriesResult =
  | ({ readonly kind: 'ok' } & MemberStoryPage)
  | { readonly kind: 'invalid-cursor' };

/** The member row position: its `created_at` text as PostgreSQL returned it, and the story. */
interface Position {
  readonly createdAt: string;
  readonly storyId: string;
}

const positionSchema = z.tuple([
  z.string(),
  z
    .string()
    .regex(
      /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/,
    )
    // A day the month does not have would reach PostgreSQL as an error.
    .refine((value) => {
      const date = value.slice(0, 10);
      const parsed = new Date(`${date}T00:00:00Z`);
      return (
        !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date)
      );
    }),
  z.uuid(),
]);

const bindingOf = (userId: string): string =>
  createHash('sha256').update(userId).digest('hex').slice(0, 16);

export function encodeStoryCursor(userId: string, position: Position): string {
  return Buffer.from(
    JSON.stringify([bindingOf(userId), position.createdAt, position.storyId]),
    'utf8',
  ).toString('base64url');
}

/** `undefined` for any malformed cursor and for a cursor issued to another actor. */
export function decodeStoryCursor(
  userId: string,
  cursor: string,
): Position | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = positionSchema.safeParse(value);
  if (!parsed.success || parsed.data[0] !== bindingOf(userId)) {
    return undefined;
  }
  return { createdAt: parsed.data[1], storyId: parsed.data[2] };
}

/**
 * The actor's readable stories, newest membership first, keyset on the member row's
 * `(created_at, story_id)`. One statement; the cursor is a position, never a grant.
 */
export async function listMemberStories(
  db: Db | Tx,
  actor: Actor,
  input: { cursor?: string | undefined; limit?: number | undefined },
): Promise<ListMemberStoriesResult> {
  const { userId } = actorSchema.parse(actor);
  const { cursor, limit } = listStoriesQuerySchema.parse(input);
  const size = limit ?? STORY_LIST_LIMITS.defaultPage;
  let after: Position | undefined;
  if (cursor !== undefined) {
    after = decodeStoryCursor(userId, cursor);
    if (after === undefined) {
      return { kind: 'invalid-cursor' };
    }
  }
  const rows = await db
    .select({
      storyId: storyMember.storyId,
      title: story.title,
      canRead: storyMember.canRead,
      canPlay: storyMember.canPlay,
      createdAt: storyMember.createdAt,
    })
    .from(storyMember)
    .innerJoin(story, eq(story.id, storyMember.storyId))
    .where(
      and(
        eq(storyMember.userId, userId),
        eq(storyMember.canRead, true),
        after === undefined
          ? undefined
          : sql`(${storyMember.createdAt}, ${storyMember.storyId}) < (${after.createdAt}::timestamptz, ${after.storyId}::uuid)`,
      ),
    )
    .orderBy(desc(storyMember.createdAt), desc(storyMember.storyId))
    .limit(size + 1);
  const pageRows = rows.slice(0, size);
  const items = pageRows.map(({ storyId, title, canRead, canPlay }) => ({
    storyId,
    title: title.trim() === '' ? UNTITLED_STORY_TITLE : title,
    canRead,
    canPlay,
  }));
  const last = pageRows[pageRows.length - 1];
  return rows.length > size && last !== undefined
    ? { kind: 'ok', items, nextCursor: encodeStoryCursor(userId, last) }
    : { kind: 'ok', items };
}

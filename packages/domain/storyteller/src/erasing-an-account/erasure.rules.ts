import { readDatabaseFailure } from '@offscreen/db';
import type { ProfileRoot } from '../profiles/profile.types.js';

/** A delete refused because rows still refer to it; PostgreSQL 18 gives RESTRICT its own code. */
const REFERRED_TO = new Set(['23503', '23001']);

/**
 * Where a story records the revision it uses. A key of any other table is not a story's use: the
 * erasure then fails, instead of keeping what should go.
 */
const USED_BY_STORIES = 'story_configuration';

/** Whether the statement was refused because a story uses the row (STL-103). */
export function isStillUsed(error: unknown): boolean {
  const sqlstate = readDatabaseFailure(error)?.sqlstate;
  if (sqlstate === undefined || !REFERRED_TO.has(sqlstate)) {
    return false;
  }
  // The server names the referring table on its own error, which the query error wraps.
  const table: unknown = Reflect.get(
    Object(Reflect.get(Object(error), 'cause') ?? error),
    'table',
  );
  return table === USED_BY_STORIES;
}

/**
 * The revisions that go of a profile without a member, given newest first: all of them, but the
 * current one of a public profile that is not archived (STL-81).
 */
export function chooseErased(
  root: Pick<ProfileRoot, 'isPublic' | 'isArchived'>,
  revisionIds: readonly string[],
): readonly string[] {
  return root.isPublic && !root.isArchived ? revisionIds.slice(1) : revisionIds;
}

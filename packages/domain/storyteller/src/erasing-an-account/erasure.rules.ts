import { readDatabaseFailure } from '@offscreen/db';
import type { ProfileRoot } from '../profiles/profile.types.js';

/** A delete refused because rows still refer to it; PostgreSQL 18 gives RESTRICT its own code. */
const REFERRED_TO = new Set(['23503', '23001']);

/** A key between these tables that refuses is a mistake here, not a story's use. */
const OWN_TABLES = new Set([
  'storyteller_profile_member',
  'storyteller_profile_revision',
  'storyteller_profile_revision_skill',
  'storyteller_profile_receipt',
  'storyteller_builtin_release',
]);

/** Whether a foreign key of another package's table refused the statement (STL-103). */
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
  return typeof table === 'string' && !OWN_TABLES.has(table);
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

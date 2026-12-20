import { eq, inArray, is, lt } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';
import type { AuthDatabase } from '../auth.js';
import { session, user } from './tables.js';

/*
 * What AuthN tells local administration about users: ID, display name and sign-up
 * time. Nothing here decides who may ask; the Admin package checks that first.
 */

/*
 * Callers pass the client from `@offscreen/db`. Its Drizzle types come from the
 * CommonJS build and these tables from the ES module build, so TypeScript cannot
 * match the two; `AuthDatabase` accepts it, and the check below narrows it to the
 * ES module type.
 */
const drizzleOf = (db: AuthDatabase) => {
  if (!is(db, PgDatabase)) {
    throw new TypeError('AuthN needs a PostgreSQL Drizzle database.');
  }
  return db;
};

export type UserSummaryForAdmin = Readonly<{
  userId: string;
  name: string;
  createdAt: string;
}>;

const accountColumns = {
  id: user.id,
  name: user.name,
  createdAt: user.createdAt,
};

const toRecord = (row: {
  id: string;
  name: string;
  createdAt: Date;
}): UserSummaryForAdmin => ({
  userId: row.id,
  name: row.name,
  createdAt: row.createdAt.toISOString(),
});

/** Only the listed users. Unknown IDs are left out; no IDs means no query. */
export async function readUserSummariesForAdmin(
  db: AuthDatabase,
  userIds: readonly string[],
): Promise<UserSummaryForAdmin[]> {
  if (userIds.length === 0) {
    return [];
  }
  const rows = await drizzleOf(db)
    .select(accountColumns)
    .from(user)
    .where(inArray(user.id, [...userIds]));
  return rows.map(toRecord);
}

export async function readUserSummaryForAdmin(
  db: AuthDatabase,
  userId: string,
): Promise<UserSummaryForAdmin | undefined> {
  const [row] = await drizzleOf(db)
    .select(accountColumns)
    .from(user)
    .where(eq(user.id, userId));
  return row && toRecord(row);
}

/**
 * For the offline local setup command only: the ID of the one user signed up with
 * exactly this email.
 */
export async function findUserIdByEmailForAdminSetup(
  db: AuthDatabase,
  email: string,
): Promise<string | undefined> {
  const rows = await drizzleOf(db)
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email))
    .limit(2);
  return rows.length === 1 ? rows[0]?.id : undefined;
}

/** Sessions nobody can use any more. The SDK deletes an expired session only when it is read again. */
export async function deleteExpiredSessions(db: AuthDatabase): Promise<void> {
  await drizzleOf(db).delete(session).where(lt(session.expiresAt, new Date()));
}

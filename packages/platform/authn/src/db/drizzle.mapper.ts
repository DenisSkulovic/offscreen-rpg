import type { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { is } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';

/** The Drizzle PostgreSQL client from `@offscreen/db` (`database.db`), as the native adapter accepts it. */
export type AuthDatabase = Parameters<typeof drizzleAdapter>[0];

/*
 * Callers pass the client from `@offscreen/db`. Its Drizzle types come from the
 * CommonJS build and these tables from the ES module build, so TypeScript cannot
 * match the two; `AuthDatabase` accepts it, and the check below narrows it to the
 * ES module type.
 */
export const toDrizzle = (db: AuthDatabase) => {
  if (!is(db, PgDatabase)) {
    throw new TypeError('AuthN needs a PostgreSQL Drizzle database.');
  }
  return db;
};

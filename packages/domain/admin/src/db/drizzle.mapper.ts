import type { Executor } from '@offscreen/db';
import { is, sql } from 'drizzle-orm';
import { NodePgDatabase, NodePgTransaction } from 'drizzle-orm/node-postgres';

/*
 * `@offscreen/db` is compiled as CommonJS and this package as an ES module, so TypeScript
 * loads Drizzle's declarations twice and cannot match that client with this package's
 * tables or `sql` queries. The runtime check narrows it to this package's Drizzle type;
 * AuthN's `db/queries.ts` does the same. It goes when `@offscreen/db` is an ES module.
 */
export const toDrizzle = (db: Executor) => {
  // A transaction is not a NodePgDatabase.
  if (!is(db, NodePgDatabase) && !is(db, NodePgTransaction)) {
    throw new TypeError('Admin needs a PostgreSQL Drizzle database.');
  }
  return db;
};

/** The values as one bound PostgreSQL array. */
export const toSqlArray = (values: readonly string[]) =>
  sql`ARRAY[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]`;

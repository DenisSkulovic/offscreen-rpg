import type { Executor } from '@offscreen/db';
import { is } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import { PgDatabase } from 'drizzle-orm/pg-core';

export type Drizzle = PgDatabase<NodePgQueryResultHKT>;

const isDrizzle = (value: unknown): value is Drizzle => is(value, PgDatabase);

/*
 * Callers pass the client or transaction from `@offscreen/db`. That package is compiled as
 * CommonJS and this one as an ES module, so TypeScript loads Drizzle's declarations twice and
 * cannot match that client with this package's tables and `sql` queries. The runtime check
 * narrows it to this package's Drizzle type. It goes when `@offscreen/db` is an ES module.
 */
export function drizzleOf(executor: Executor): Drizzle {
  if (!isDrizzle(executor)) {
    throw new TypeError('The text store needs a PostgreSQL Drizzle database.');
  }
  return executor;
}

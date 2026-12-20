import { is, sql } from 'drizzle-orm';
import {
  customType,
  PgColumn,
  timestamp,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { storedText } from '@offscreen/text-versioning/db';

export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
export const hex64 = (column: string) =>
  sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
export const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

/** Binary column (zstd frames); read and written as a Node `Buffer`. */
export const bytea = customType<{ data: Buffer }>({
  dataType: () => 'bytea',
});

/*
 * The `(scope_id, id)` columns of the store's `stored_text`, which a story record's text reference
 * targets. The store's package is an ES module, so TypeScript sees its Drizzle types as a second
 * copy; the runtime check narrows the columns to this package's copy.
 */
export function storedTextKey(): [AnyPgColumn, AnyPgColumn] {
  const { scopeId, id } = storedText;
  if (!is(scopeId, PgColumn) || !is(id, PgColumn)) {
    throw new TypeError('The text store needs PostgreSQL Drizzle columns.');
  }
  return [scopeId, id];
}

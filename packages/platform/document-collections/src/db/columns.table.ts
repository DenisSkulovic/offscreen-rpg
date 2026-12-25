import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { customType, timestamp } from 'drizzle-orm/pg-core';
import type { PgTimestampStringBuilderInitial } from 'drizzle-orm/pg-core';

/** `text` compared and ordered bytewise (C collation): logical paths are case-sensitive. */
export const cText = customType<{ readonly data: string }>({
  dataType: () => 'text COLLATE "C"',
});

/** PostgreSQL full-text vector; written only by SQL `to_tsvector`, never read into TypeScript. */
export const tsvector = customType<{ readonly data: string }>({
  dataType: () => 'tsvector',
});

export function ts(name: string): PgTimestampStringBuilderInitial<string> {
  return timestamp(name, { withTimezone: true, mode: 'string' });
}

export function hex64(column: string): SQL {
  return sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
}

export function inList(column: string, values: readonly string[]): SQL {
  return sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;
}

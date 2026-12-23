import { sql } from 'drizzle-orm';
import { customType, timestamp } from 'drizzle-orm/pg-core';

export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
export const hex64 = (column: string) =>
  sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
export const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

/** `text` compared and ordered bytewise (C collation): logical paths are case-sensitive. */
export const cText = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"',
});
/** PostgreSQL full-text vector; written only by SQL `to_tsvector`, never read into TypeScript. */
export const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

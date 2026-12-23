import { sql } from 'drizzle-orm';
import { timestamp } from 'drizzle-orm/pg-core';

export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
export const hex64 = (column: string) =>
  sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
export const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

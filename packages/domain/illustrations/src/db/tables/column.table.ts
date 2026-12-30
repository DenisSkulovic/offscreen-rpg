import { sql } from 'drizzle-orm';
import { timestamp } from 'drizzle-orm/pg-core';

/** A time with its zone, as an ISO string. */
export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
export const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

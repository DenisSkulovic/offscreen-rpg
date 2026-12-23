import { sql, type SQL } from 'drizzle-orm';

/** An instant as ISO 8601 text with microseconds, which PostgreSQL reads back exactly. */
export const iso = (expression: SQL): SQL =>
  sql`to_char(${expression} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

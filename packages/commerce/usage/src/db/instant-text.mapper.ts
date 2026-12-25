import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

/** An instant as ISO 8601 text with microseconds, which PostgreSQL reads back exactly. */
export function iso(expression: SQL): SQL {
  return sql`to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

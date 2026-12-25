import { sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';

/** `column <> ALL (ARRAY[…]::uuid[])` over already normalized ids; undefined when none. */
export function maskedOut(
  column: AnyColumn,
  ids: ReadonlySet<string>,
): SQL | undefined {
  if (ids.size === 0) {
    return undefined;
  }
  return sql`${column} <> ALL (ARRAY[${sql.join(
    [...ids].map((id) => sql`${id}`),
    sql`, `,
  )}]::uuid[])`;
}

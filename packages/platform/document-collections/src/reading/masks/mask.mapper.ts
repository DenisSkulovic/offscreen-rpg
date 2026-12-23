import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

/** `column <> all(array[...]::uuid[])` over already normalized ids; undefined when none. */
export function maskedOut(
  column: AnyColumn,
  ids: ReadonlySet<string>,
): SQL | undefined {
  if (ids.size === 0) {
    return undefined;
  }
  return sql`${column} <> all(array[${sql.join(
    [...ids].map((id) => sql`${id}`),
    sql`, `,
  )}]::uuid[])`;
}

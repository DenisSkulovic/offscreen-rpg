import { sql, type AnyColumn, type SQL } from 'drizzle-orm';

/** Bind-parameter bound: one masked id is one parameter in a single statement. */
export const MAX_MASKED_DOCUMENTS = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MaskRefusal = 'too-many-masked' | 'invalid-masked-id';

/**
 * The one masking rule for search, grep and history: at most MAX_MASKED_DOCUMENTS ids, each
 * a UUID in any letter case, compared in its canonical lower-case form (PostgreSQL renders
 * `uuid` lower-case, so a verbatim text comparison would silently fail open on an upper-case
 * id). Search and history return the refusal as `invalid-query`; grep throws it.
 */
export function normalizeMaskedIds(
  masked: ReadonlySet<string> | undefined,
):
  | { readonly ok: true; readonly ids: ReadonlySet<string> }
  | { readonly ok: false; readonly reason: MaskRefusal } {
  if (masked === undefined || masked.size === 0) {
    return { ok: true, ids: new Set() };
  }
  if (masked.size > MAX_MASKED_DOCUMENTS) {
    return { ok: false, reason: 'too-many-masked' };
  }
  const ids = new Set<string>();
  for (const id of masked) {
    if (typeof id !== 'string' || !UUID.test(id)) {
      return { ok: false, reason: 'invalid-masked-id' };
    }
    ids.add(id.toLowerCase());
  }
  return { ok: true, ids };
}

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

import { isUuid } from '../operations/identifier.rules.js';

export type MaskRefusal = 'too_many_masked' | 'invalid_masked_id';

/** Bind-parameter bound: one masked id is one parameter in a single statement. */
export const MAX_MASKED_DOCUMENTS = 5000;

/**
 * The one masking rule for search, grep and history: at most MAX_MASKED_DOCUMENTS ids, each
 * a UUID in any letter case, compared in its canonical lower-case form (PostgreSQL renders
 * `uuid` lower-case, so a verbatim text comparison would silently fail open on an upper-case
 * id). Search and history return the refusal as `invalid_query`; grep throws it.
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
    return { ok: false, reason: 'too_many_masked' };
  }
  const ids = new Set<string>();
  for (const id of masked) {
    if (typeof id !== 'string' || !isUuid(id)) {
      return { ok: false, reason: 'invalid_masked_id' };
    }
    ids.add(id.toLowerCase());
  }
  return { ok: true, ids };
}

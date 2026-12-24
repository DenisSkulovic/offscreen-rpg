import type { EditionRef } from '../../versions/edition.types.js';
import { MAX_PAGE } from '../../versions/page.rules.js';
import { cursorBinding, decodeCursor, encodeCursor } from './cursor.rules.js';
import { normalizeMaskedIds } from '../../masks/mask.rules.js';
import { validateQuery } from './query.rules.js';
import type {
  CursorKey,
  FoundHits,
  InvalidCursor,
  InvalidQuery,
  SearchRequest,
  SearchResult,
} from './search.types.js';

// Policy of DC-89 (REQUIREMENTS.md). Export it if a caller must size its own deadline against it.
const DEFAULT_SEARCH_TIMEOUT_MS = 10_000;

/** A validated search, before any SQL. */
export interface SearchPlan {
  readonly masked: ReadonlySet<string>;
  readonly limit: number;
  readonly binding: string;
  readonly after: CursorKey | undefined;
  readonly timeoutMs: number;
}

export function planSearch(
  scope: EditionRef,
  input: SearchRequest,
):
  | { readonly plan: SearchPlan }
  | { readonly refused: InvalidQuery | InvalidCursor } {
  const invalid = validateQuery(input.query, input.mode);
  if (invalid !== undefined) {
    return { refused: invalid };
  }
  const normalized = normalizeMaskedIds(input.maskedDocumentIds);
  if (!normalized.ok) {
    return { refused: { kind: 'invalid-query', reason: normalized.reason } };
  }
  const limit = Math.min(Math.max(Math.floor(input.limit) || 1, 1), MAX_PAGE);
  const binding = cursorBinding(scope, input.mode, input.query);
  let after: CursorKey | undefined;
  if (input.cursor !== undefined) {
    after = decodeCursor(input.cursor, binding, input.mode);
    if (after === undefined) {
      return { refused: { kind: 'invalid-cursor' } };
    }
  }
  const timeoutMs = Math.max(
    1,
    Math.floor(input.statementTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS),
  );
  return { plan: { masked: normalized.ids, limit, binding, after, timeoutMs } };
}

/** The page of the hits fetched with one beyond the limit, with the cursor when more follow. */
export function searchPage(found: FoundHits, plan: SearchPlan): SearchResult {
  const { limit, binding } = plan;
  const lastKey = found.keys[limit - 1];
  const more = found.items.length > limit && lastKey !== undefined;
  return {
    kind: 'ok',
    items: found.items.slice(0, limit),
    ...(more ? { nextCursor: encodeCursor(binding, lastKey) } : {}),
    ...(found.incomplete ? { incomplete: true as const } : {}),
  };
}

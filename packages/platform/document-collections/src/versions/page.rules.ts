export const MAX_PAGE = 100;

/** A caller's page limit held to whole numbers in 1..MAX_PAGE; `usual` when it names none. */
export function clampLimit(
  limit: number | undefined,
  usual = MAX_PAGE,
): number {
  const asked = Math.floor(limit ?? usual);
  return Number.isNaN(asked) ? 1 : Math.min(Math.max(asked, 1), MAX_PAGE);
}

/**
 * The page of rows fetched with one row beyond `limit`, and the row the next page continues
 * after when more follow.
 */
export function splitPage<Row>(
  rows: readonly Row[],
  limit: number,
): { readonly page: readonly Row[]; readonly continueAfter?: Row } {
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return rows.length > limit && last !== undefined
    ? { page, continueAfter: last }
    : { page };
}

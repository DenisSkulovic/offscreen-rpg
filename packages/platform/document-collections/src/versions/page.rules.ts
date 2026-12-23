export const MAX_PAGE = 100;

/** A caller's page limit held to 1..MAX_PAGE; a whole page when it names none. */
export function clampLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? MAX_PAGE, 1), MAX_PAGE);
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

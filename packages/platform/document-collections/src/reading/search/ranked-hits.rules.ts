import type { CursorKey, RankedWorkingBody } from './search.types.js';

/** UTF-8 byte order, PostgreSQL's `C` collation for the text this package stores. */
const compareC = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

/** A ranked hit beside the version it ranked. */
export interface PlacedHit<Row> {
  readonly hit: RankedWorkingBody;
  readonly row: Row;
}

interface Position {
  readonly path: string;
  readonly document_id: string;
}

const isAfter = <Row extends Position>(
  { hit, row }: PlacedHit<Row>,
  after: CursorKey | undefined,
): boolean => {
  if (after?.score === undefined) {
    return true;
  }
  const score = Number(after.score);
  return (
    hit.score < score ||
    (hit.score === score &&
      (compareC(row.path, after.path) ||
        compareC(row.document_id, after.documentId)) > 0)
  );
};

/**
 * The hits after the cursor in the order (score desc, path C, document id), at most `fetch`,
 * each beside its version. A hit with no version is dropped.
 */
export function orderHits<Row extends Position>(
  ranked: readonly RankedWorkingBody[],
  rows: readonly Row[],
  after: CursorKey | undefined,
  fetch: number,
): PlacedHit<Row>[] {
  const byId = new Map(rows.map((row) => [row.document_id, row]));
  return ranked
    .flatMap((hit) => {
      const row = byId.get(hit.id);
      return row === undefined ? [] : [{ hit, row }];
    })
    .sort(
      (a, b) =>
        b.hit.score - a.hit.score ||
        compareC(a.row.path, b.row.path) ||
        compareC(a.row.document_id, b.row.document_id),
    )
    .filter((placed) => isAfter(placed, after))
    .slice(0, fetch);
}

/** Score descending, then id. */
export function compareRanked(
  a: RankedWorkingBody,
  b: RankedWorkingBody,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

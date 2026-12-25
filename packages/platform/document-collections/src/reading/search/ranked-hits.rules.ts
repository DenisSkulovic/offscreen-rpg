import type { CursorKey, RankedWorkingBody } from './search.types.js';

/** A ranked hit beside the version it ranked. */
export interface PlacedHit<Row> {
  readonly hit: RankedWorkingBody;
  readonly row: Row;
}

interface Position {
  readonly path: string;
  readonly document_id: string;
}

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
    .sort(comparePlaced)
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

/** Score descending, then path, then document id. */
function comparePlaced(
  left: PlacedHit<Position>,
  right: PlacedHit<Position>,
): number {
  if (left.hit.score !== right.hit.score) {
    return right.hit.score - left.hit.score;
  }
  const byPath = compareC(left.row.path, right.row.path);
  return byPath === 0
    ? compareC(left.row.document_id, right.row.document_id)
    : byPath;
}

/** UTF-8 byte order, PostgreSQL's `C` collation for the text this package stores. */
function compareC(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function isAfter<Row extends Position>(
  { hit, row }: PlacedHit<Row>,
  after: CursorKey | undefined,
): boolean {
  if (after?.score === undefined) {
    return true;
  }
  const last = {
    hit: { ...hit, score: Number(after.score) },
    row: { path: after.path, document_id: after.documentId },
  };
  return comparePlaced({ hit, row }, last) > 0;
}

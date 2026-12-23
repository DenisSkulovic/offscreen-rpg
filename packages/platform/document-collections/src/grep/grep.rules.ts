/** Decoded text per batch on the on-demand path, so the deadline is checked between batches. */
const DECODE_BATCH_BYTES = 8 * 1024 * 1024;

/** Page body ids in path order, grouped into batches of at most `DECODE_BATCH_BYTES` (at least one each). */
export function decodeBatches(
  rows: readonly { textId: string; utf8Bytes: number }[],
): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (current.length > 0 && bytes + row.utf8Bytes > DECODE_BATCH_BYTES) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row.textId);
    bytes += row.utf8Bytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/** Whether the operation was aborted or its `performance.now()` deadline has passed. */
export function isOutOfTime(scope: {
  readonly deadlineAt: number;
  readonly signal?: AbortSignal | undefined;
}): boolean {
  return (
    scope.signal?.aborted === true || performance.now() >= scope.deadlineAt
  );
}

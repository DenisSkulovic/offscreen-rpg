/** One line of a difference: kept, added by the later text, or removed from the earlier one. */
export interface DiffLine {
  readonly kind: 'same' | 'added' | 'removed';
  readonly line: string;
}

/** Texts longer than this many lines are not compared: the difference would cost more than it shows. */
const DIFF_MAX_LINES = 2000;

/** `lengths[i][j]` is the common subsequence length of `a[i..]` and `b[j..]`. */
function commonLengths(a: readonly string[], b: readonly string[]) {
  const lengths = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  const at = (i: number, j: number): number => lengths[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = lengths[i];
      if (row !== undefined) {
        row[j] =
          a[i] === b[j]
            ? at(i + 1, j + 1) + 1
            : Math.max(at(i + 1, j), at(i, j + 1));
      }
    }
  }
  return at;
}

function nextKind(position: {
  a: readonly string[];
  b: readonly string[];
  commonAfter: (i: number, j: number) => number;
  i: number;
  j: number;
}): DiffLine['kind'] {
  const { a, b, commonAfter, i, j } = position;
  if (i < a.length && j < b.length && a[i] === b[j]) {
    return 'same';
  }
  const canAdd = j < b.length;
  const canRemove = i < a.length;
  if (
    canAdd &&
    (!canRemove || commonAfter(i, j + 1) >= commonAfter(i + 1, j))
  ) {
    return 'added';
  }
  return 'removed';
}

const splitLines = (text: string): string[] =>
  text === '' ? [] : text.split('\n');

/**
 * The line difference between two texts (SP-140): a longest-common-subsequence over lines.
 * `null` when either text is too long to compare (the caller reports it as truncated).
 */
export function lineDiff(before: string, after: string): DiffLine[] | null {
  const a = splitLines(before);
  const b = splitLines(after);
  if (a.length > DIFF_MAX_LINES || b.length > DIFF_MAX_LINES) {
    return null;
  }
  const commonAfter = commonLengths(a, b);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const kind = nextKind({ a, b, commonAfter, i, j });
    if (kind === 'same') {
      out.push({ kind, line: a[i] ?? '' });
      i += 1;
      j += 1;
    } else if (kind === 'added') {
      out.push({ kind, line: b[j] ?? '' });
      j += 1;
    } else {
      out.push({ kind, line: a[i] ?? '' });
      i += 1;
    }
  }
  return out;
}

import { diffArrays } from 'diff';

/** One line of a difference: kept, added by the later text, or removed from the earlier one. */
export interface DiffLine {
  readonly kind: 'same' | 'added' | 'removed';
  readonly line: string;
}

/** Texts longer than this many lines are not compared: the difference would cost more than it shows. */
const DIFF_MAX_LINES = 2000;

function kindOf(change: {
  added: boolean;
  removed: boolean;
}): DiffLine['kind'] {
  if (change.added) {
    return 'added';
  }
  return change.removed ? 'removed' : 'same';
}

const splitLines = (text: string): string[] =>
  text === '' ? [] : text.split('\n');

/**
 * The line difference between two texts (SP-140), where replaced lines come before their
 * replacements. `null` when either text is too long to compare (the caller reports it as
 * truncated).
 */
export function lineDiff(before: string, after: string): DiffLine[] | null {
  const a = splitLines(before);
  const b = splitLines(after);
  if (a.length > DIFF_MAX_LINES || b.length > DIFF_MAX_LINES) {
    return null;
  }
  return diffArrays(a, b).flatMap((change) => {
    const kind = kindOf(change);
    return change.value.map((line) => ({ kind, line }));
  });
}

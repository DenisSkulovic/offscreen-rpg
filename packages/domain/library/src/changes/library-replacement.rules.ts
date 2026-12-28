// A replacement of all documents as the changes it makes of the Library, decided from facts
// already read, and what it cannot take.
import type { LiveDocument } from '../reading/library-reading.types.js';
import type {
  LibraryChanges,
  ReplacementProblem,
} from './library-change.types.js';

/** LIB-54: what a replacement is given that it cannot take, or that it publishes nothing. */
function replacementProblems({
  publish,
  remove,
}: LibraryChanges): ReplacementProblem[] {
  return [
    ...publish.flatMap<ReplacementProblem>(({ from }, index) =>
      from === undefined ? [] : [{ code: 'earlier_path', index, path: from }],
    ),
    ...remove.map(
      (path, index) => ({ code: 'removal_given', index, path }) as const,
    ),
    ...(publish.length > 0 ? [] : [{ code: 'nothing_published' } as const]),
  ];
}

/**
 * The changes as they are checked and saved. A replacement removes every live document that it
 * does not publish (LIB-52), and is refused with what it cannot take (LIB-54).
 */
export function resolveChanges(
  changes: LibraryChanges,
  live: ReadonlyMap<string, LiveDocument>,
): {
  readonly resolved: LibraryChanges;
  readonly refused: ReplacementProblem[] | undefined;
} {
  if (changes.replaceAll !== true) {
    return { resolved: changes, refused: undefined };
  }
  const published = new Set(changes.publish.map((p) => p.path));
  return {
    resolved: {
      publish: changes.publish.map(({ path, text }) => ({ path, text })),
      remove: [...live.keys()].filter((path) => !published.has(path)),
    },
    refused: replacementProblems(changes),
  };
}

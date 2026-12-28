// What a check finds wrong in changes, as codes, decided from facts already read, and the edition
// that a check judges and a commit saves.
import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
  type ManagerContext,
  type ChangeIssue,
} from '@offscreen/document-collections';
import { calculateDigest } from '@offscreen/text-versioning';
import type { LiveDocument } from '../reading/library-reading.types.js';
import { toEditionChanges } from './library-change.mapper.js';
import type {
  ChangeProblem,
  EditionProblem,
  LibraryChanges,
  ProposedCommit,
  ReplacementProblem,
} from './library-change.types.js';

/** Changes, and the paths their caller expects the Library to hold afterwards. */
type Asked = LibraryChanges & { readonly expected: readonly string[] };

type Library = ReadonlyMap<string, LiveDocument>;

/** Each path Document Collections' rule refuses. */
function invalidPaths(
  field: 'publish' | 'from' | 'remove' | 'expected',
  paths: readonly (string | undefined)[],
): ChangeProblem[] {
  return paths.flatMap((path, index) => {
    if (path === undefined) {
      return [];
    }
    const violation = pathViolation(path);
    return violation === undefined
      ? []
      : [{ code: 'invalid_path', field, index, path, violation }];
  });
}

/** The documents that keep their path: neither removed nor moved away. */
function staying({ publish, remove }: LibraryChanges, live: Library): string[] {
  const leaving = new Set([...remove, ...publish.map((p) => p.from)]);
  return [...live.keys()].filter((path) => !leaving.has(path));
}

/** LIB-49: each move that cannot be made. */
function moveProblems(changes: LibraryChanges, live: Library): ChangeProblem[] {
  const stays = new Set(staying(changes, live));
  const froms = changes.publish.map((p) => p.from);
  return changes.publish.flatMap<ChangeProblem>(({ path, from }, index) => {
    if (from === undefined || pathViolation(from) !== undefined) {
      return [];
    }
    if (!live.has(from)) {
      return [{ code: 'nothing_to_move', index, path: from }];
    }
    if (froms.indexOf(from) < index) {
      return [{ code: 'moved_twice', index, path: from }];
    }
    return stays.has(path) ? [{ code: 'occupied', index, path }] : [];
  });
}

/** Each removal that is named twice, contradicts an entry or names no document. */
function removalProblems(
  { publish, remove }: LibraryChanges,
  live: Library,
): ChangeProblem[] {
  const moved = new Set(publish.map((p) => p.from));
  const revised = new Set(
    publish.filter((p) => p.from === undefined).map((p) => p.path),
  );
  return remove.flatMap<ChangeProblem>((path, index) => {
    if (remove.indexOf(path) < index) {
      return [{ code: 'removed_twice', index, path }];
    }
    if (moved.has(path)) {
      return [{ code: 'also_moved', index, path }];
    }
    if (revised.has(path)) {
      return [{ code: 'also_published', index, path }];
    }
    return live.has(path) || pathViolation(path) !== undefined
      ? []
      : [{ code: 'nothing_to_remove', index, path }];
  });
}

/** Changes that contradict each other or name a document that is not, or would not be, there. */
function conflictingChanges(changes: Asked, live: Library): ChangeProblem[] {
  const published = changes.publish.map((p) => p.path);
  const after = new Set([...staying(changes, live), ...published]);
  return [
    ...published.flatMap<ChangeProblem>((path, index) =>
      published.indexOf(path) < index
        ? [{ code: 'published_twice', index, path }]
        : [],
    ),
    ...moveProblems(changes, live),
    ...removalProblems(changes, live),
    ...changes.expected.flatMap<ChangeProblem>((path, index) =>
      after.has(path) || pathViolation(path) !== undefined
        ? []
        : [{ code: 'expected_absent', index, path }],
    ),
  ];
}

/** A path that would be both a document and the folder of another. */
function folderCollisions(
  changes: LibraryChanges,
  live: Library,
): ChangeProblem[] {
  const paths = new Set([
    ...staying(changes, live),
    ...changes.publish.map((p) => p.path),
  ]);
  const collision = pathSetCollision([...paths]);
  return collision === undefined
    ? []
    : [
        {
          code: 'folder_collision',
          path: collision.path,
          other: collision.other,
        },
      ];
}

/**
 * The path of another document that holds exactly this text and stays beside it: one the changes
 * neither remove nor give a different text. `own` is the document the entry keeps, if any.
 */
function findHolder(
  library: Library,
  { own, text }: { own: LiveDocument | undefined; text: string },
  leaving: (path: string, text: string) => boolean,
): string | undefined {
  const digest = calculateDigest(text);
  if (own?.digest === digest) {
    return undefined;
  }
  for (const [other, document] of library) {
    if (document.digest === digest && !leaving(other, text)) {
      return other;
    }
  }
  return undefined;
}

/** LIB-35: each entry that copies a document the Library keeps. */
function copies(
  { publish, remove }: LibraryChanges,
  live: Library,
): ChangeProblem[] {
  const removed = new Set(remove);
  const moved = new Set(publish.map((p) => p.from));
  /** The path now of the document an entry keeps; none when it can only be a new one. */
  const keptFrom = ({ path, from }: LibraryChanges['publish'][number]) =>
    from ?? (moved.has(path) ? undefined : path);
  // By that path: the text the changes give the document, if they give one.
  const written = new Map(publish.map((p) => [keptFrom(p), p.text]));
  const leaving = (path: string, text: string) =>
    removed.has(path) || (written.get(path) ?? text) !== text;
  return publish.flatMap<ChangeProblem>((entry, index) => {
    const { path, text } = entry;
    const own = live.get(keptFrom(entry) ?? '');
    const holder =
      text === undefined ? undefined : findHolder(live, { own, text }, leaving);
    return holder === undefined ? [] : [{ code: 'copy', index, path, holder }];
  });
}

/** Everything the changes name wrongly, against the documents the Library holds (LIB-33 to LIB-35, LIB-49). */
function findChangeProblems(changes: Asked, live: Library): ChangeProblem[] {
  const invalid = [
    ...invalidPaths(
      'publish',
      changes.publish.map((p) => p.path),
    ),
    ...invalidPaths(
      'from',
      changes.publish.map((p) => p.from),
    ),
    ...invalidPaths('remove', changes.remove),
    ...invalidPaths('expected', changes.expected),
  ];
  return [
    ...invalid,
    ...conflictingChanges(changes, live),
    ...(invalid.length > 0 ? [] : folderCollisions(changes, live)),
    ...copies(changes, live),
  ];
}

const PARTS = ['title', 'body', 'path'] as const;

/** An issue of an entry's title, text or path is told of that entry; any other as it is. */
function toEditionProblem(issue: ChangeIssue): EditionProblem {
  const part = PARTS.find((p) => p === issue.part);
  return issue.change === undefined || part === undefined
    ? { code: 'refused_edition', ...issue }
    : {
        code: 'refused_change',
        index: issue.change,
        part,
        reason: issue.reason,
      };
}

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
  live: Library,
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

/** Where an edition is made: on which edition of which collection, by which operation. */
interface EditionAt {
  readonly collectionId: string;
  readonly operationId: string;
  readonly baseEdition: number;
}

/** The edition the changes make, checked by Document Collections' rules and not yet saved. */
export function prepareEdition(
  manager: ManagerContext,
  at: EditionAt,
  changes: LibraryChanges,
  live: Library,
): ReturnType<typeof prepareManagedEdition> {
  return prepareManagedEdition(manager, {
    ...at,
    changes: toEditionChanges(changes, live),
  });
}

/**
 * LIB-36: what Document Collections' own rules refuse in the edition the changes make. For changes
 * in which `findChangeProblems` finds nothing and every entry has its text.
 */
function findEditionProblems(
  manager: ManagerContext,
  at: EditionAt,
  changes: LibraryChanges,
  live: Library,
): EditionProblem[] {
  const prepared = prepareEdition(manager, at, changes, live);
  return prepared.kind === 'ok' ? [] : prepared.issues.map(toEditionProblem);
}

/** Every problem of the changes; their edition is judged only when nothing keeps it from being made. */
export function judgeChanges(
  manager: ManagerContext,
  at: EditionAt,
  { changes, expected }: Pick<ProposedCommit, 'changes' | 'expected'>,
  live: Library,
): {
  readonly problems: ChangeProblem[];
  readonly editionProblems: EditionProblem[];
  readonly replacementProblems?: ReplacementProblem[];
} {
  const { resolved, refused } = resolveChanges(changes, live);
  const problems = findChangeProblems({ ...resolved, expected }, live);
  const complete = resolved.publish.every(
    ({ text, from }) => text !== undefined || from !== undefined,
  );
  return {
    problems,
    editionProblems:
      problems.length === 0 && !refused?.length && complete
        ? findEditionProblems(manager, at, resolved, live)
        : [],
    ...(refused && { replacementProblems: refused }),
  };
}

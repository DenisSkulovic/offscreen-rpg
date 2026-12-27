// SP-293 to SP-296, SP-330: what a Library refuses in plain changes, decided from facts already read.
import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { calculateDigest } from '@offscreen/text-versioning';
import { toEditionChanges } from './library-change.mapper.js';
import {
  SPOILER_DOCUMENT_LIMIT,
  type ChangeProblem,
  type EditionProblem,
  type LibraryChanges,
  type LiveDocument,
} from './library.types.js';

/** Changes, and the paths their caller expects the Library to hold afterwards. */
type Asked = LibraryChanges & { readonly expected: readonly string[] };

type Library = ReadonlyMap<string, LiveDocument>;

/** Each path Document Collections' rule refuses. */
function invalidPaths(
  field: 'publish' | 'remove' | 'expected',
  paths: readonly string[],
): ChangeProblem[] {
  return paths.flatMap((path, index) => {
    const violation = pathViolation(path);
    return violation === undefined
      ? []
      : [{ code: 'invalid_path', field, index, path, violation }];
  });
}

/** Changes that contradict each other or name a document that is not, or would not be, there. */
function conflictingChanges(
  { publish, remove, expected }: Asked,
  live: Library,
): ChangeProblem[] {
  const published = publish.map((p) => p.path);
  const removed = new Set(remove);
  const after = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...published,
  ]);
  return [
    ...published.flatMap<ChangeProblem>((path, index) =>
      published.indexOf(path) < index
        ? [{ code: 'published_twice', index, path }]
        : [],
    ),
    ...remove.flatMap<ChangeProblem>((path, index) => {
      if (remove.indexOf(path) < index) {
        return [{ code: 'removed_twice', index, path }];
      }
      if (published.includes(path)) {
        return [{ code: 'also_published', index, path }];
      }
      return live.has(path) || pathViolation(path) !== undefined
        ? []
        : [{ code: 'nothing_to_remove', index, path }];
    }),
    ...expected.flatMap<ChangeProblem>((path, index) =>
      after.has(path) || pathViolation(path) !== undefined
        ? []
        : [{ code: 'expected_absent', index, path }],
    ),
  ];
}

/** A path that would be both a document and the folder of another. */
function folderCollisions(
  { publish, remove }: LibraryChanges,
  live: Library,
): ChangeProblem[] {
  const removed = new Set(remove);
  const paths = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...publish.map((p) => p.path),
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
 * neither remove nor publish with a different text.
 */
function findHolder(
  library: Library,
  { path, text }: { path: string; text: string },
  leaving: (path: string, text: string) => boolean,
): string | undefined {
  const digest = calculateDigest(text);
  if (library.get(path)?.digest === digest) {
    return undefined;
  }
  for (const [other, document] of library) {
    if (document.digest === digest && !leaving(other, text)) {
      return other;
    }
  }
  return undefined;
}

/** SP-295: each entry that copies a document the Library keeps to another path. */
function copies(
  { publish, remove }: LibraryChanges,
  live: Library,
): ChangeProblem[] {
  const removed = new Set(remove);
  const written = new Map(publish.map(({ path, text }) => [path, text]));
  const leaving = (path: string, text: string) =>
    removed.has(path) || (written.get(path) ?? text) !== text;
  return publish.flatMap<ChangeProblem>(({ path, text }, index) => {
    const holder =
      text === undefined
        ? undefined
        : findHolder(live, { path, text }, leaving);
    return holder === undefined ? [] : [{ code: 'copy', index, path, holder }];
  });
}

/** Everything the changes name wrongly, against the documents the Library holds (SP-293 to SP-295). */
export function findChangeProblems(
  changes: Asked,
  live: Library,
): ChangeProblem[] {
  const invalid = [
    ...invalidPaths(
      'publish',
      changes.publish.map((p) => p.path),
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

const CHANGE_ISSUE =
  /^changes\.(\d+)\.(title|body|path)(?:: (nul|ill_formed|too_large)$)?(.*)$/s;

const PARTS = ['title', 'body', 'path'] as const;
const REASONS = ['nul', 'ill_formed', 'too_large'] as const;

function toEditionProblem(issue: string): EditionProblem {
  const match = CHANGE_ISSUE.exec(issue);
  const part = PARTS.find((p) => p === match?.[2]);
  if (match === null || part === undefined) {
    return { code: 'refused_edition', issue };
  }
  const reason = REASONS.find((r) => r === match[3]);
  return {
    code: 'refused_change',
    index: Number(match[1]),
    part,
    ...(reason !== undefined && { reason }),
    detail: match[4] ?? '',
  };
}

/**
 * SP-294: what Document Collections' own rules refuse in the edition the changes make. For changes
 * in which `findChangeProblems` finds nothing and every entry has its text.
 */
export function findEditionProblems(
  manager: Parameters<typeof prepareManagedEdition>[0],
  at: {
    readonly collectionId: string;
    readonly operationId: string;
    readonly baseEdition: number;
  },
  changes: LibraryChanges,
  live: Library,
): EditionProblem[] {
  const prepared = prepareManagedEdition(manager, {
    ...at,
    changes: toEditionChanges(changes, live),
  });
  return prepared.kind === 'ok' ? [] : prepared.issues.map(toEditionProblem);
}

/** SP-330: whether publishing these would take the Library past its lifetime spoiler bound. */
export function pastSpoilerLimit(
  held: number,
  publish: readonly { readonly path: string; readonly spoiler: boolean }[],
  live: Library,
): boolean {
  const added = publish.filter((p) => p.spoiler && !live.has(p.path)).length;
  return held + added > SPOILER_DOCUMENT_LIMIT;
}

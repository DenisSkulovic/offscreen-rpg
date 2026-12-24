// SP-61, SP-62: what a proposal names wrongly, decided from facts already read.
import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import { calculateDigest } from '@offscreen/text-versioning';
import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { normalize } from '../turn/workspace/workspace.rules.js';
import {
  toLibraryChanges,
  toManager,
  toProposalIssue,
} from './library-change.mapper.js';

/** SP-62: the fields whose text the story cannot store, the sealed proposal included. */
export function unstorableText(value: unknown, at = ''): string[] {
  if (typeof value === 'string') {
    return value.includes('\0') ? [`${at}: holds a NUL character`] : [];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    unstorableText(inner, at === '' ? key : `${at}.${key}`),
  );
}

const SLASHES = 'must not start or end with "/" or contain an empty part';

/** The Library's path rules in words. */
const PATH_WORDS: Record<
  NonNullable<ReturnType<typeof pathViolation>>,
  string
> = {
  'not-string': 'must be text',
  'not-nfc': 'must use composed (NFC) characters',
  'ill-formed': 'holds a broken character',
  'too-long': `is too long: at most ${String(DOCUMENT_LIMITS.pathUnits)} characters and ${String(DOCUMENT_LIMITS.pathBytes)} bytes`,
  'too-many-segments': `has too many parts: at most ${String(DOCUMENT_LIMITS.pathSegments)}`,
  'empty-segment': SLASHES,
  'dot-segment': 'must not contain a "." or ".." part',
  'forbidden-character':
    'must not contain a control character, a backslash or a colon',
};

/** Each path the Library's own rule refuses, by the field that names it. */
function invalidPaths(
  field: (index: number) => string,
  paths: readonly string[],
): string[] {
  return paths.flatMap((path, index) => {
    const violation = pathViolation(path);
    return violation === undefined
      ? []
      : [`${field(index)} "${path}": ${PATH_WORDS[violation]}`];
  });
}

/** Changes that contradict each other or name a document that is not, or would not be, there. */
function conflictingChanges(
  proposal: Pick<Proposal, 'publish' | 'remove' | 'atHand'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const published = proposal.publish.map((p) => p.path);
  const removed = new Set(proposal.remove);
  const after = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...published,
  ]);
  return [
    ...published.flatMap((path, i) =>
      published.indexOf(path) < i
        ? [`publish.${String(i)}.path: ${path} is published twice`]
        : [],
    ),
    ...proposal.remove.flatMap((path, i) => {
      const at = `remove.${String(i)}`;
      if (proposal.remove.indexOf(path) < i) {
        return [`${at}: ${path} is removed twice`];
      }
      if (published.includes(path)) {
        return [`${at}: ${path} is also published`];
      }
      return live.has(path) || pathViolation(path) !== undefined
        ? []
        : [`${at}: there is no document at ${path}`];
    }),
    ...proposal.atHand.flatMap((path, i) =>
      after.has(path) || pathViolation(path) !== undefined
        ? []
        : [
            `atHand.${String(i)}: there will be no document at ${path} after this publication`,
          ],
    ),
  ];
}

/** A path that would be both a document and the folder of another. */
function folderCollisions(
  proposal: Pick<Proposal, 'publish' | 'remove'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const removed = new Set(proposal.remove);
  const paths = new Set([
    ...[...live.keys()].filter((path) => !removed.has(path)),
    ...proposal.publish.map((p) => p.path),
  ]);
  const collision = pathSetCollision([...paths]);
  return collision === undefined
    ? []
    : [
        `publish: ${collision.other} is a document, so it cannot also be the folder of ${collision.path}`,
      ];
}

/** Every change the proposal names wrongly, against the paths the Library holds (SP-62). */
export function changeProblems(
  proposal: Pick<Proposal, 'publish' | 'remove' | 'atHand'>,
  live: ReadonlyMap<string, unknown>,
): string[] {
  const invalid = [
    ...invalidPaths(
      (i) => `publish.${String(i)}.path`,
      proposal.publish.map((p) => p.path),
    ),
    ...invalidPaths((i) => `remove.${String(i)}`, proposal.remove),
    ...invalidPaths((i) => `atHand.${String(i)}`, proposal.atHand),
  ];
  return [
    ...invalid,
    ...conflictingChanges(proposal, live),
    ...(invalid.length > 0 ? [] : folderCollisions(proposal, live)),
  ];
}

type Library = ReadonlyMap<string, LiveDocument>;

/**
 * The path of another document that holds exactly this text and stays beside it: one the proposal
 * neither removes nor publishes with a different text.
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

/**
 * Each publish entry that names a missing workspace file, or copies a document the Library keeps
 * to another path. A document's own unchanged text changes nothing and is accepted.
 */
function publishEntryProblems(
  library: Library,
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): string[] {
  const { files, passage } = texts;
  const passageFile =
    'file' in proposal.passage ? proposal.passage.file : undefined;
  const removed = new Set(proposal.remove);
  const written = new Map(
    proposal.publish.map(({ path, file }) => [path, files.get(file)]),
  );
  const leaving = (path: string, text: string) =>
    removed.has(path) || (written.get(path) ?? text) !== text;
  const problems: string[] = [];
  for (const [i, { file, path }] of proposal.publish.entries()) {
    const text = files.get(file);
    if (text === undefined) {
      const held = [file, path].find((p) => library.has(p));
      problems.push(
        held === undefined
          ? `${file}: the workspace has no such file`
          : `${file}: the workspace has no such file; the Library already holds ${held}, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text`,
      );
      continue;
    }
    if (file === passageFile || text === passage) {
      problems.push(
        `publish.${String(i)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`,
      );
      continue;
    }
    const holder = findHolder(library, { path, text }, leaving);
    if (holder !== undefined) {
      problems.push(
        `publish.${String(i)}.path "${path}": this text is identical to the Library document ${holder}, which stays as it is; publish only new or changed documents`,
      );
    }
  }
  return problems;
}

/** The story's Library as it stands, and who would change it. */
export interface LibraryState {
  readonly storyId: string;
  readonly actorId: string;
  readonly attemptId: string;
  readonly library: string;
  readonly edition: number;
  readonly live: ReadonlyMap<string, LiveDocument>;
}

/**
 * SP-62: what the Library would refuse in the changes: names that contradict it or copy it, else
 * what Document Collections' own rules refuse in the edition they make.
 */
export function editionProblems(
  state: LibraryState,
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): string[] {
  const { live } = state;
  const found = [
    ...changeProblems(proposal, live),
    ...publishEntryProblems(live, proposal, texts),
  ];
  // The edition's own rules need changes that are otherwise sound.
  if (found.length > 0) {
    return found;
  }
  const prepared = prepareManagedEdition(
    toManager(state.storyId, state.actorId),
    {
      collectionId: state.library,
      operationId: state.attemptId,
      baseEdition: state.edition,
      changes: toLibraryChanges(proposal, live, texts.files),
    },
  );
  return prepared.kind === 'ok' ? [] : prepared.issues.map(toProposalIssue);
}

/**
 * The part of the proposal whose files the workspace holds, so the other checks still run, and
 * the passage file it does not. A missing published file is named with what the Library holds
 * (publishEntryProblems).
 */
export function omitMissingFiles(
  proposal: Proposal,
  paths: readonly string[],
): { readonly readable: Proposal; readonly missing: string[] } {
  const files = new Set(paths);
  const held = (file: string) => files.has(normalize(file));
  const { passage } = proposal;
  const absent = 'file' in passage && !held(passage.file);
  return {
    readable: {
      ...proposal,
      passage: absent ? { text: '-' } : passage,
      publish: proposal.publish.filter((p) => held(p.file)),
    },
    missing: absent ? [`${passage.file}: the workspace has no such file`] : [],
  };
}

/** Every problem in one refusal: a part already refused for its form is not named twice. */
export function everyProblem(
  form: readonly string[],
  found: readonly string[],
): string[] {
  const part = (problem: string) => problem.replace(/:.*$/su, ': ');
  return [
    ...form,
    ...found.filter((p) => !form.some((f) => f.startsWith(part(p)))),
  ];
}

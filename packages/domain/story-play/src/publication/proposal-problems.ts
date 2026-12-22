import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
  readDocumentAt,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import type { Proposal } from '../schemas/proposal.js';
import { publishedAgain } from './unchanged.js';
import { nextInputProblems, type NextPolicy } from './next-input.js';
import { managerOf } from './library-manager.js';
import {
  beyondSpoilerLimit,
  currentEdition,
  liveDocuments,
  proposalChanges,
  type Live,
} from './publish-proposal.js';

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

const SPOILER_LIMIT_PROBLEM =
  'spoiler-limit: the Library holds too many spoiler documents; publish new ones with spoiler: false, or remove some that are no longer needed';

/** What to do about each refusal of a published file's text. */
const BODY_WORDS: ReadonlyMap<string, string> = new Map([
  ['nul', 'holds a NUL character; write the file again without it'],
  ['ill-formed', 'holds a broken character; write the file again'],
  ['too-large', 'is too large for one document; split it into several'],
]);

/** A refusal of the edition's own rules, named by the proposal field it came from. */
const inProposalTerms = (issue: string): string =>
  issue.replace(
    /^changes\.(\d+)\.(title|body|path)(?:: (nul|ill-formed|too-large)$)?/,
    (_, index: string, part: string, reason?: string) => {
      if (part === 'body') {
        const words = BODY_WORDS.get(reason ?? '');
        return `publish.${index}.file${words === undefined ? '' : `: ${words}`}`;
      }
      return part === 'title'
        ? `publish.${index}.path: the title, the last part of the path`
        : `publish.${index}.path`;
    },
  );

/** Reads one live document's text in the edition. */
const documentText =
  (tx: Tx, ref: { collectionId: string; edition: number }) =>
  async (document: Live) => {
    const read = await readDocumentAt(tx, {
      ref,
      documentId: document.documentId,
      versionId: document.versionId,
      authorize: () => Promise.resolve(),
    });
    return read.kind === 'ok' ? read.text : undefined;
  };

/**
 * SP-62: what the story's Library would refuse in a proposal, found before the seal by Document
 * Collections' own rules over the Library as it stands.
 */
export async function libraryProblems(
  db: Db,
  attempt: {
    readonly storyId: string;
    readonly actorId: string;
    readonly attemptId: string;
    readonly nextPolicy: NextPolicy;
  },
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): Promise<string[]> {
  const { files } = texts;
  return db.transaction(async (tx) => {
    const { storyId, actorId, attemptId, nextPolicy } = attempt;
    const { library, edition } = await currentEdition(tx, storyId, actorId);
    const live = await liveDocuments(tx, library, edition);
    const found = [
      ...changeProblems(proposal, live),
      ...(await publishedAgain(
        { live, textOf: documentText(tx, { collectionId: library, edition }) },
        proposal,
        files,
      )),
    ];
    const next = await nextInputProblems(
      tx,
      { storyId, collectionId: library, edition, nextPolicy },
      proposal,
      texts,
    );
    // The edition's own rules need changes that are otherwise sound.
    if (found.length > 0) {
      return [...found, ...next];
    }
    const prepared = prepareManagedEdition(managerOf(storyId, actorId), {
      collectionId: library,
      operationId: attemptId,
      baseEdition: edition,
      changes: proposalChanges(proposal, live, files),
    });
    if (prepared.kind !== 'ok') {
      return [...prepared.issues.map(inProposalTerms), ...next];
    }
    const tooMany = await beyondSpoilerLimit(tx, library, proposal, live);
    return [...(tooMany ? [SPOILER_LIMIT_PROBLEM] : []), ...next];
  });
}

import { DOCUMENT_LIMITS } from '@offscreen/document-collections/schemas';
import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
  listDocumentsByPathAt,
  readDocumentAt,
} from '@offscreen/document-collections';
import { assembleModelContext, CONTEXT_CAPS } from '@offscreen/agents/turn';
import { readCaptureForAdmission } from '@offscreen/stories';
import { composeOrientation } from '@offscreen/storyteller';
import type { Db, Tx } from '@offscreen/db';
import type { Proposal } from '../schemas/proposal.js';
import {
  chosenOptionText,
  STEP_MISSION,
  stepContext,
} from '../step-context.js';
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
  proposal: Proposal,
  live: ReadonlyMap<string, Live>,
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
  proposal: Proposal,
  live: ReadonlyMap<string, Live>,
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

/** A refusal of the edition's own rules, named by the proposal field it came from. */
const inProposalTerms = (issue: string): string =>
  issue.replace(
    /^changes\.(\d+)\.(title|body|path)/,
    (_, index: string, part: string) => {
      if (part === 'body') {
        return `publish.${index}.file`;
      }
      return part === 'title'
        ? `publish.${index}.path: the title, the last part of the path`
        : `publish.${index}.path`;
    },
  );

/** The text a document at hand would have after this publication. */
async function textAfter(
  tx: Tx,
  library: { readonly collectionId: string; readonly edition: number },
  publication: {
    readonly proposal: Proposal;
    readonly files: ReadonlyMap<string, string>;
  },
  path: string,
): Promise<string> {
  const published = publication.proposal.publish.find((p) => p.path === path);
  if (published !== undefined) {
    return publication.files.get(published.file) ?? '';
  }
  const authorize = () => Promise.resolve();
  const listed = await listDocumentsByPathAt(tx, {
    ref: library,
    path,
    limit: 1,
    authorize,
  });
  const found = listed.kind === 'ok' ? listed.documents[0] : undefined;
  if (found === undefined) {
    return '';
  }
  const read = await readDocumentAt(tx, {
    ref: library,
    documentId: found.documentId,
    versionId: found.versionId,
    authorize,
  });
  return read.kind === 'ok' ? read.text : '';
}

/** The limits the next step is told, as its policy gives them. */
export type NextPolicy = Parameters<typeof stepContext>[0]['policy'];

/** The longest option the participant may choose, as the next step would be told it. */
function largestOption(options: Proposal['options']): string {
  return options
    .map(chosenOptionText)
    .reduce(
      (a, b) => (Buffer.byteLength(b) > Buffer.byteLength(a) ? b : a),
      ' ',
    );
}

/**
 * SP-231: whether the next step could carry this passage with these documents at hand. The input
 * is composed as the step composes it and judged by Agents' own context rule; the option with the
 * most bytes stands for the one the participant may choose.
 */
async function nextInputProblems(
  tx: Tx,
  library: {
    readonly storyId: string;
    readonly collectionId: string;
    readonly edition: number;
    readonly nextPolicy: NextPolicy;
  },
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): Promise<string[]> {
  const { storyId } = library;
  const capture = await readCaptureForAdmission(tx, storyId);
  const atHand = [];
  for (const path of new Set(proposal.atHand)) {
    const text = await textAfter(
      tx,
      library,
      { proposal, files: texts.files },
      path,
    );
    atHand.push({ path, title: path, versionId: storyId, text });
  }
  const { userInput } = composeOrientation(
    { instructions: '', hasSkills: false },
    stepContext({
      capture,
      policy: library.nextPolicy,
      continuation: {
        latestPassage: texts.passage || ' ',
        chosenOption: largestOption(proposal.options),
      },
      atHand,
    }),
  );
  const context = assembleModelContext({
    instructions: ' ',
    mission: STEP_MISSION,
    userInput,
  });
  if (context.ok || context.code !== 'text-too-large') {
    return [];
  }
  const size = Buffer.byteLength(userInput, 'utf8');
  return [
    `${proposal.atHand.length === 0 ? 'passage' : 'atHand'}: the next step would be given ${String(size)} bytes (the premise, this passage and the documents at hand) and can take ${String(CONTEXT_CAPS.missionInputBytes)}; keep fewer or shorter documents at hand, or shorten the passage`,
  ];
}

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
  const invalid = [
    ...invalidPaths(
      (i) => `publish.${String(i)}.path`,
      proposal.publish.map((p) => p.path),
    ),
    ...invalidPaths((i) => `remove.${String(i)}`, proposal.remove),
    ...invalidPaths((i) => `atHand.${String(i)}`, proposal.atHand),
  ];
  return db.transaction(async (tx) => {
    const { storyId, actorId, attemptId, nextPolicy } = attempt;
    const { library, edition } = await currentEdition(tx, storyId, actorId);
    const live = await liveDocuments(tx, library, edition);
    const found = [
      ...invalid,
      ...conflictingChanges(proposal, live),
      ...(invalid.length > 0 ? [] : folderCollisions(proposal, live)),
    ];
    const next = await nextInputProblems(
      tx,
      { storyId, collectionId: library, edition, nextPolicy },
      proposal,
      texts,
    );
    // The edition's own rules need changes that are otherwise sound.
    const complete = proposal.publish.every((p) => files.has(p.file));
    if (found.length > 0 || !complete) {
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
    return [
      ...(tooMany
        ? ['spoiler-limit: the Library holds too many spoiler documents']
        : []),
      ...next,
    ];
  });
}

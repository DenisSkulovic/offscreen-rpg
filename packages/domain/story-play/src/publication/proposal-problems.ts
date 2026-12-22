import {
  pathSetCollision,
  pathViolation,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import type { Proposal } from '../schemas/proposal.js';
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
    return value.includes('\0') || /\p{Surrogate}/u.test(value)
      ? [`${at}: holds a NUL character or ill-formed Unicode`]
      : [];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) =>
    unstorableText(inner, at === '' ? key : `${at}.${key}`),
  );
}

/** Each path the Library's own rule refuses, by the field that names it. */
function invalidPaths(field: string, paths: readonly string[]): string[] {
  return paths.flatMap((path, index) => {
    const violation = pathViolation(path);
    return violation === undefined
      ? []
      : [`${field}.${String(index)}: ${violation}`];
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
      return live.has(path) ? [] : [`${at}: there is no document at ${path}`];
    }),
    ...proposal.atHand.flatMap((path, i) =>
      after.has(path)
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
  },
  proposal: Proposal,
  files: ReadonlyMap<string, string>,
): Promise<string[]> {
  const invalid = [
    ...invalidPaths(
      'publish',
      proposal.publish.map((p) => p.path),
    ).map((problem) => problem.replace(':', '.path:')),
    ...invalidPaths('remove', proposal.remove),
    ...invalidPaths('atHand', proposal.atHand),
  ];
  if (invalid.length > 0) {
    return invalid;
  }
  return db.transaction(async (tx) => {
    const { storyId, actorId, attemptId } = attempt;
    const { library, edition } = await currentEdition(tx, storyId, actorId);
    const live = await liveDocuments(tx, library, edition);
    const conflicts = conflictingChanges(proposal, live);
    const problems =
      conflicts.length > 0 ? conflicts : folderCollisions(proposal, live);
    if (problems.length > 0) {
      return problems;
    }
    const prepared = prepareManagedEdition(managerOf(storyId, actorId), {
      collectionId: library,
      operationId: attemptId,
      baseEdition: edition,
      changes: proposalChanges(proposal, live, files),
    });
    if (prepared.kind !== 'ok') {
      return prepared.issues.map(inProposalTerms);
    }
    return (await beyondSpoilerLimit(tx, library, proposal, live))
      ? ['spoiler-limit: the Library holds too many spoiler documents']
      : [];
  });
}

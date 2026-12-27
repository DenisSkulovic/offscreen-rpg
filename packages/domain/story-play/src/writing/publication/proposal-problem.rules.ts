// SP-61, SP-62: what a proposal names wrongly, decided from facts already read.
import { toManager } from '../../library/library-change.mapper.js';
import {
  findChangeProblems,
  findEditionProblems,
} from '../../library/library-change.rules.js';
import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { normalize } from '../turn/workspace/workspace.rules.js';
import { toChangeWords, toEditionWords } from './library-problem.rules.js';
import { toLibraryChanges } from './proposal-change.mapper.js';

/** SP-292: the fields whose text the story cannot store, the sealed proposal included. */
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

/**
 * What only a proposal gets wrong in each publish entry, a missing workspace file or the passage,
 * else what the Library found the entry to copy.
 */
function publishEntryProblems(
  live: ReadonlyMap<string, LiveDocument>,
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
  copies: ReadonlyMap<number, string>,
): string[] {
  const passageFile =
    'file' in proposal.passage ? proposal.passage.file : undefined;
  return proposal.publish.flatMap(({ file, path }, i) => {
    const text = texts.files.get(file);
    if (text === undefined) {
      const held = [file, path].find((p) => live.has(p));
      return [
        held === undefined
          ? `${file}: the workspace has no such file`
          : `${file}: the workspace has no such file; the Library already holds ${held}, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text`,
      ];
    }
    if (file === passageFile || text === texts.passage) {
      return [
        `publish.${String(i)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`,
      ];
    }
    const copy = copies.get(i);
    return copy === undefined ? [] : [copy];
  });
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
 * SP-293 to SP-298: what keeps the changes from being published: what is wrong with how they are
 * named or filled, else what Document Collections' own rules refuse in the edition they make.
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
  const changes = toLibraryChanges(proposal, texts.files);
  const wrong = findChangeProblems(
    { ...changes, expected: proposal.atHand },
    live,
  );
  const copies = new Map(
    wrong.flatMap((p) =>
      p.code === 'copy' ? [[p.index, toChangeWords(p)] as const] : [],
    ),
  );
  const found = [
    ...wrong.filter((p) => p.code !== 'copy').map(toChangeWords),
    ...publishEntryProblems(live, proposal, texts, copies),
  ];
  // The edition's own rules need changes that are otherwise sound.
  if (found.length > 0) {
    return found;
  }
  return findEditionProblems(
    toManager(state.storyId, state.actorId),
    {
      collectionId: state.library,
      operationId: state.attemptId,
      baseEdition: state.edition,
    },
    changes,
    live,
  ).map(toEditionWords);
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

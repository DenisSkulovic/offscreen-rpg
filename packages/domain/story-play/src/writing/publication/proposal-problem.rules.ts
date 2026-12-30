// SP-61, SP-62: what a proposal names wrongly, decided from facts already read.
import type { LibraryCheck, LiveDocument } from '@offscreen/library';
import type { Submission } from '../../schemas/proposal.schema.js';
import { normalize } from '../turn/workspace/workspace.rules.js';
import { toChangeWords, toEditionWords } from './library-problem.rules.js';

/**
 * SP-402: the fields whose text the story cannot store, the sealed proposal included. A passage's
 * words were tidied before (SP-400), so what is left to find is in its paths.
 */
export function unstorableText(value: unknown, at = ''): string[] {
  if (typeof value === 'string') {
    if (value.includes('\0')) {
      return [`${at}: holds a NUL character`];
    }
    return value.isWellFormed()
      ? []
      : [`${at}: holds half of a character pair`];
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
  proposal: Submission,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
  copies: ReadonlyMap<number, string>,
): string[] {
  const passageFile =
    'passage' in proposal && 'file' in proposal.passage
      ? proposal.passage.file
      : undefined;
  return proposal.publish.flatMap(({ file, from, path }, i) => {
    if (file === undefined) {
      return [];
    }
    const text = texts.files.get(file);
    if (text === undefined) {
      if (from !== undefined) {
        return [
          `${file}: the workspace has no such file; leave out file to move the document with its text`,
        ];
      }
      const held = [file, path].find((p) => live.has(p));
      return [
        held === undefined
          ? `${file}: the workspace has no such file`
          : `${file}: the workspace has no such file; the Library already holds ${held}, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text`,
      ];
    }
    if (
      'passage' in proposal &&
      (file === passageFile || text === texts.passage)
    ) {
      return [
        `publish.${String(i)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`,
      ];
    }
    const copy = copies.get(i);
    return copy === undefined ? [] : [copy];
  });
}

/**
 * SP-293 to SP-298: what keeps the changes from being published: what is wrong with how they are
 * named or filled, else what Document Collections' own rules refuse in the edition they make.
 */
export function editionProblems(
  check: Pick<LibraryCheck, 'live' | 'problems' | 'editionProblems'>,
  proposal: Submission,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): string[] {
  const { problems } = check;
  // SP-360: the writer of a setup is told of no document that it replaces.
  const live: typeof check.live =
    'passage' in proposal ? check.live : new Map();
  const copies = new Map(
    problems.flatMap((p) =>
      p.code === 'copy'
        ? [[p.index, toChangeWords(p, proposal.publish)] as const]
        : [],
    ),
  );
  const found = [
    ...problems
      .filter((p) => p.code !== 'copy')
      .map((p) => toChangeWords(p, proposal.publish)),
    ...publishEntryProblems(live, proposal, texts, copies),
  ];
  // The edition's own rules are told only for changes that are otherwise sound.
  return found.length > 0 ? found : check.editionProblems.map(toEditionWords);
}

/**
 * The part of the proposal whose files the workspace holds, so the other checks still run, and
 * the passage file it does not. A missing published file is named with what the Library holds
 * (publishEntryProblems).
 */
export function omitMissingFiles<T extends Submission>(
  proposal: T,
  paths: readonly string[],
): { readonly readable: T; readonly missing: string[] } {
  const files = new Set(paths);
  const held = (file: string) => files.has(normalize(file));
  const has = ({ file }: { readonly file?: string | undefined }) =>
    file === undefined || held(file);
  if (!('passage' in proposal)) {
    const publish = proposal.publish.filter(has);
    return { readable: { ...proposal, publish }, missing: [] };
  }
  const { passage } = proposal;
  const absent = 'file' in passage && !held(passage.file);
  return {
    readable: {
      ...proposal,
      passage: absent ? { text: '-' } : passage,
      publish: proposal.publish.filter(has),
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

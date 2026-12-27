// SP-61, SP-62: what a proposal names wrongly, decided from facts already read.
import type { LibraryCheck } from '@offscreen/library';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { normalize } from '../turn/workspace/workspace.rules.js';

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
 * SP-293 to SP-298: what keeps the changes from being published: what is wrong with how they are
 * named or filled, else what Document Collections' own rules refuse in the edition they make.
 */
export function editionProblems(
  _check: Pick<LibraryCheck, 'live' | 'problems' | 'editionProblems'>,
  _proposal: Proposal,
  _texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): string[] {
  throw new Error('not built');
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

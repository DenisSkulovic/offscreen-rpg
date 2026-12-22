// SP-61, SP-62: what a submission's own parts and the workspace decide, from facts already read.
import { PASSAGE_UNITS, type Proposal } from '../schemas/proposal.js';
import { normalize } from '../workspace/files.js';

/** An empty passage, or one over the bound, given as text or as a file (SP-194). */
export function passageProblems(passage: string): string[] {
  if (passage.length === 0) {
    return ['passage: the passage is empty'];
  }
  return passage.length > PASSAGE_UNITS
    ? [
        `passage: a passage is at most ${String(PASSAGE_UNITS)} characters, and this one is longer`,
      ]
    : [];
}

/**
 * The part of the proposal whose files the workspace holds, so the other checks still run, and
 * the passage file it does not. A missing published file is named with what the Library holds
 * (publishedAgain).
 */
export function heldFiles(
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
  const part = (problem: string) => `${problem.split(':')[0] ?? ''}: `;
  return [
    ...form,
    ...found.filter((p) => !form.some((f) => f.startsWith(part(p)))),
  ];
}

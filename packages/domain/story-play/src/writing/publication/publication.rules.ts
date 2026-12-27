import { PASSAGE_UNITS } from '../../schemas/proposal.schema.js';

/** An empty passage, or one over the bound, given as text or as a file (SP-193). */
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

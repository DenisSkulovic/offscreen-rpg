import { pastSpoilerLimit } from '../../library/library-change.rules.js';
import type { LiveDocument } from '../../library/library.types.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';

const SPOILER_LIMIT_PROBLEM =
  'spoiler-limit: the Library holds too many spoiler documents; publish new ones with spoiler: false, or remove some that are no longer needed';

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

export const spoilerProblems = (
  held: number,
  publish: Proposal['publish'],
  live: ReadonlyMap<string, LiveDocument>,
): string[] =>
  pastSpoilerLimit(held, publish, live) ? [SPOILER_LIMIT_PROBLEM] : [];

import type { LiveDocument } from '../../library/library.types.js';
import {
  PASSAGE_UNITS,
  SPOILER_DOCUMENT_LIMIT,
  type Proposal,
} from '../../schemas/proposal.schema.js';

const SPOILER_LIMIT_PROBLEM =
  'spoiler-limit: the Library holds too many spoiler documents; publish new ones with spoiler: false, or remove some that are no longer needed';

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

/** SP-330: whether a publication would take the Library past its lifetime spoiler bound. */
export function pastSpoilerLimit(
  held: number,
  proposal: Proposal,
  live: ReadonlyMap<string, LiveDocument>,
): boolean {
  const added = proposal.publish.filter(
    (p) => p.spoiler && !live.has(p.path),
  ).length;
  return held + added > SPOILER_DOCUMENT_LIMIT;
}

export const spoilerProblems = (
  held: number,
  proposal: Proposal,
  live: ReadonlyMap<string, LiveDocument>,
): string[] =>
  pastSpoilerLimit(held, proposal, live) ? [SPOILER_LIMIT_PROBLEM] : [];

import { toStoredScene } from '../../schemas/look.rules.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';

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

/**
 * What a passage's row keeps of its look (SP-388): the scene submitted, nothing for neutral, and
 * with neither a copy of what the passage before it keeps, as it is stored.
 */
export function keptScene(asked: Proposal['scene'], before: unknown): unknown {
  if (asked === undefined) {
    return before ?? undefined;
  }
  return asked === 'neutral' ? undefined : toStoredScene(asked);
}

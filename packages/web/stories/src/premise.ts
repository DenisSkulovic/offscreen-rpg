import { STORY_LIMITS } from '@offscreen/stories/schemas';

/** The Stories bound on a Story Prompt, in UTF-16 code units. */
export const PREMISE_LIMIT = STORY_LIMITS.directionUnits;

/** Why no story can begin from this text, if so (STW-56). */
export function premiseProblem(premise: string): 'blank' | 'too_long' | null {
  if (premise.trim() === '') {
    return 'blank';
  }
  return premise.length > PREMISE_LIMIT ? 'too_long' : null;
}

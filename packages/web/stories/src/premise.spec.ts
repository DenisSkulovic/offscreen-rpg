import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { describe, expect, it } from 'vitest';
import { PREMISE_LIMIT, premiseProblem } from './premise';

describe('the Story Prompt', () => {
  it('STW-11 has the bound of Stories, not one restated', () => {
    expect(PREMISE_LIMIT).toBe(STORY_LIMITS.directionUnits);
  });

  it('STW-11 STW-56 is wrong while blank, and beyond the bound in UTF-16 code units', () => {
    const emoji = '\u{1F600}';
    expect(premiseProblem('')).toBe('blank');
    expect(premiseProblem(' \n ')).toBe('blank');
    expect(premiseProblem('a'.repeat(PREMISE_LIMIT - 2) + emoji)).toBeNull();
    expect(premiseProblem('a'.repeat(PREMISE_LIMIT - 1) + emoji)).toBe(
      'too_long',
    );
  });
});

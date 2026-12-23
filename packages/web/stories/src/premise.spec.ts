import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { describe, expect, it } from 'vitest';
import { PREMISE_LIMIT } from './premise';

describe('the Story Prompt bound', () => {
  it('STW-11 is read from Stories, not restated', () => {
    expect(PREMISE_LIMIT).toBe(STORY_LIMITS.directionUnits);
  });
});

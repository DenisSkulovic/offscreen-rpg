import { describe, expect, it } from 'vitest';
import { profile } from '../test/fixtures/api';
import { isEdited } from './storyteller-choice';

describe('an edited storyteller prompt', () => {
  it('STW-47 is one that differs at all from the revision’s own text', () => {
    const chosen = profile(1, 'Novelist');
    const own = chosen.instructions;
    expect(isEdited({ profile: chosen, prompt: own })).toBe(false);
    expect(isEdited({ profile: chosen, prompt: `${own} ` })).toBe(true);
  });
});

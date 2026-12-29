import { describe, expect, it } from 'vitest';
import { HOME_ACTION, STATE_TEXT } from './story-state';

describe('story state', () => {
  it('STW-86 STW-97 STW-120 words each state on its own, and continues only a playable story', () => {
    expect(new Set(Object.values(STATE_TEXT)).size).toBe(6);
    expect(
      Object.entries(HOME_ACTION).filter(([, action]) => action === 'Continue'),
    ).toEqual([['playable', 'Continue']]);
  });
});

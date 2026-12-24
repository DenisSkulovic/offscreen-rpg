import { describe, expect, it } from 'vitest';
import { storyKeys } from './story-keys';

describe('storyKeys', () => {
  it('SPW-24 keeps the refusal marker outside what a story drops', () => {
    const story = storyKeys.story('o', 's').slice(0, 3);
    expect(storyKeys.passages('o', 's').slice(0, 3)).toEqual(story);
    expect(storyKeys.refusal('o', 's').slice(0, 3)).not.toEqual(story);
  });
});

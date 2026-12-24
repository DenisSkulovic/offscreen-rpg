import { describe, expect, it } from 'vitest';
import { launchStatusHref, storyHref } from './address';

describe('page addresses', () => {
  it('STW-20 STW-23 keep an identifier inside its part of the address', () => {
    expect(storyHref('a/b?c')).toBe('/stories/a%2Fb%3Fc');
    expect(launchStatusHref('a/b?c')).toBe('/stories/starts/a%2Fb%3Fc');
  });
});

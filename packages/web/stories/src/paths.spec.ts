import { describe, expect, it } from 'vitest';
import {
  readStartPath,
  startOfferPath,
  startPath,
  storyListPath,
} from './paths';

describe('API paths', () => {
  it('STW-7 carries the server cursor encoded, and none on the first page', () => {
    expect(storyListPath()).toBe('/api/stories');
    expect(storyListPath('a+b/=')).toBe('/api/stories?cursor=a%2Bb%2F%3D');
  });

  it('STW-20 STW-48 keeps a client key and a mode inside their part of the address', () => {
    expect(startPath).toBe('/api/stories');
    expect(readStartPath('a/b?c')).toBe('/api/stories/starts/a%2Fb%3Fc');
    expect(startOfferPath('scripted&x=1')).toBe(
      '/api/stories/start-offer?mode=scripted%26x%3D1',
    );
  });
});

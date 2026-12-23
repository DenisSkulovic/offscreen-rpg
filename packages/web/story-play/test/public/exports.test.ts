import { describe, expect, it, vi } from 'vitest';
import * as root from '@offscreen/story-play-web';
import * as server from '@offscreen/story-play-web/server';

vi.mock('server-only', () => ({}));

const names = (entry: object) => Object.keys(entry).sort();

describe('public surface', () => {
  it('SPW-42 the root exports exactly the three screens', () => {
    expect(names(root)).toEqual([
      'JournalScreen',
      'NowScreen',
      'PublicationScreen',
    ]);
    expect(Object.values(root).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });

  it('SPW-43 the server entry exports exactly loadStoryView', () => {
    expect(names(server)).toEqual(['loadStoryView']);
    expect(Object.values(server).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });
});

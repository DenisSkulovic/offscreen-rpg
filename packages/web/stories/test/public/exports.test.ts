import { describe, expect, it, vi } from 'vitest';
import * as root from '@offscreen/stories-web';
import * as server from '@offscreen/stories-web/server';

vi.mock('server-only', () => ({}));

const names = (entry: object) => Object.keys(entry).sort();

describe('public surface', () => {
  it('STW-39 the root exports exactly the screens, the skeleton and what a host wires', () => {
    expect(names(root)).toEqual([
      'HomeScreen',
      'LaunchStatusScreen',
      'MyStoriesScreen',
      'NewStoryScreen',
      'StoriesSkeleton',
      'TypedTextGuard',
      'describeKeptText',
      'forgetTypedText',
    ]);
    expect(Object.values(root).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });

  it('STW-39 the server entry exports exactly loadStories', () => {
    expect(names(server)).toEqual(['loadStories']);
    expect(Object.values(server).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });
});

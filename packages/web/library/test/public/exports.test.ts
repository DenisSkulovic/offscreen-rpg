import { describe, expect, it, vi } from 'vitest';
import * as root from '@offscreen/library-web';
import * as server from '@offscreen/library-web/server';

vi.mock('server-only', () => ({}));

const names = (entry: object) => Object.keys(entry).sort();

describe('public surface', () => {
  it('LW-21 the root exports exactly ArchiveScreen', () => {
    expect(names(root)).toEqual(['ArchiveScreen']);
    expect(typeof root.ArchiveScreen).toBe('function');
  });

  it('LW-21 the server entry exports exactly loadArchive', () => {
    expect(names(server)).toEqual(['loadArchive']);
    expect(Object.values(server).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });
});

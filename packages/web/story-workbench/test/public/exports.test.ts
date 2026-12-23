import { describe, expect, it, vi } from 'vitest';
import * as root from '@offscreen/story-workbench-web';
import * as server from '@offscreen/story-workbench-web/server';

vi.mock('server-only', () => ({}));

const names = (entry: object) => Object.keys(entry).sort();

describe('public surface', () => {
  it('SWB-24 the root exports exactly the embedded and full workbench', () => {
    expect(names(root)).toEqual(['EmbeddedWorkbench', 'WorkbenchScreen']);
    expect(Object.values(root).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });

  it('SWB-25 the server entry exports exactly loadCanInspect', () => {
    expect(names(server)).toEqual(['loadCanInspect']);
    expect(Object.values(server).every((v) => typeof v === 'function')).toBe(
      true,
    );
  });
});

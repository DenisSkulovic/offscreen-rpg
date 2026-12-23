import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/admin-web';
import * as server from '@offscreen/admin-web/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('ADW-32 the root exports exactly the five Control components', () => {
    expect(Object.keys(browser).sort()).toEqual([
      'AccountDetailScreen',
      'AccountListScreen',
      'ControlLoading',
      'ControlShell',
      'ControlUnavailable',
    ]);
    for (const value of Object.values(browser)) {
      expect(typeof value).toBe('function');
    }
  });

  it('ADW-33 the server entry exports exactly loadAdminEntry', () => {
    expect(Object.keys(server)).toEqual(['loadAdminEntry']);
    expect(typeof server.loadAdminEntry).toBe('function');
  });
});

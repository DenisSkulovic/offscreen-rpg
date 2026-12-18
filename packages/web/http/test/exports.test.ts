import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/web-http';
import * as server from '@offscreen/web-http/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('WH-24 the root exports exactly ApiError, isOwnerRefusal and requestJson', () => {
    expect(Object.keys(browser).sort()).toEqual([
      'ApiError',
      'isOwnerRefusal',
      'requestJson',
    ]);
  });

  it('WH-25 the server entry exports exactly ApiError and requestJson', () => {
    expect(Object.keys(server).sort()).toEqual(['ApiError', 'requestJson']);
  });
});

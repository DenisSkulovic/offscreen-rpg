import { describe, expect, it, vi } from 'vitest';
import * as browser from '@offscreen/web-http';
import * as server from '@offscreen/web-http/server';

vi.mock('server-only', () => ({}));

describe('public surface', () => {
  it('WH-24 the root exports exactly its seven names', () => {
    expect(Object.keys(browser).sort()).toEqual([
      'ApiError',
      'WRITE_DEADLINE_MS',
      'isOwnerRefusal',
      'keepStreamOpen',
      'problemSchema',
      'requestJson',
      'retryTransientOnce',
    ]);
  });

  it('WH-24 the server entry exports exactly ApiError and requestJson', () => {
    expect(Object.keys(server).sort()).toEqual(['ApiError', 'requestJson']);
  });

  it('WH-6 the server entry sends the cookie and origin its caller passes', async () => {
    const fetchMock = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await server.requestJson({
      origin: 'http://api.test',
      cookie: 'session=1',
      path: '/api/stories/home',
      ownerTag: 'owner-1',
      schema: { safeParse: () => ({ success: true as const, data: {} }) },
      problemSchema: browser.problemSchema,
    });
    vi.unstubAllGlobals();
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('http://api.test/api/stories/home');
    expect(new Headers(call?.[1].headers).get('cookie')).toBe('session=1');
  });
});

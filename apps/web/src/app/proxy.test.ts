// @vitest-environment node
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config, proxy } from '../../proxy';
import { REQUESTED_PATH_HEADER } from '../server/requested-path';

const TRACE_HEADERS = ['traceparent', 'tracestate', 'baggage'];

function forwarded(url: string) {
  const response = proxy(
    new NextRequest(url, {
      headers: {
        traceparent: '00-11111111111111111111111111111111-2222222222222222-01',
        tracestate: 'vendor=value',
        baggage: 'key=value',
        cookie: 'session=s',
      },
    }),
  );
  // Next replaces the request's headers with exactly the listed ones.
  return response.headers.get('x-middleware-override-headers')?.split(',');
}

describe('development forwarding', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-55 the development forwarding drops browser trace-context headers before the API', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(
      unstable_doesMiddlewareMatch({ config, url: 'http://localhost/api/me' }),
    ).toBe(true);
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: 'http://localhost/api/me',
        headers: { 'next-router-prefetch': '1' },
      }),
    ).toBe(true);
    const headers = forwarded('http://localhost/api/me');
    expect(headers).toContain('cookie');
    for (const name of TRACE_HEADERS) {
      expect(headers).not.toContain(name);
    }
  });

  it('WEB-55 outside development an /api request is left as it is', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(forwarded('http://localhost/api/me')).toBeUndefined();
  });
});

describe('requested page', () => {
  const requested = (url: string, headers: Record<string, string> = {}) =>
    proxy(new NextRequest(url, { headers })).headers.get(
      `x-middleware-request-${REQUESTED_PATH_HEADER}`,
    );

  it('WEB-57 a page request carries the requested path and query to the page, without the framework parameter', () => {
    expect(requested('http://localhost/stories/s1?view=journal')).toBe(
      '/stories/s1?view=journal',
    );
    expect(requested('http://localhost/stories/s1?_rsc=abc&view=journal')).toBe(
      '/stories/s1?view=journal',
    );
    expect(requested('http://localhost/home?_rsc=abc')).toBe('/home');
  });

  it('WEB-57 a browser cannot choose the requested path itself', () => {
    expect(
      requested('http://localhost/home', {
        [REQUESTED_PATH_HEADER]: '/elsewhere',
      }),
    ).toBe('/home');
  });
});

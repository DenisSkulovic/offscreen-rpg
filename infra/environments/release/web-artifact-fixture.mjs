#!/usr/bin/env node
/**
 * Synthetic `GET /api/me` fixture for the provider-free Web artifact witness (WEB-D01-H4).
 *
 * Test-only and never an API: it answers the one request the Web server makes. A synthetic cookie
 * A or B yields a distinct valid `{id,name,email}`; anything else is 401. The mode comes from argv
 * and counts safe request classes only (never cookies, queries, headers or bodies):
 * `--mode=normal|unavailable|invalid|redirect|slow|held`, `--cookie-a=`, `--cookie-b=`,
 * `--other-host=<redirect target host:port>`, `--port=<n>`. `GET /__counts` returns the counts.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const MODES = Object.freeze([
  'normal',
  'unavailable',
  'invalid',
  'redirect',
  'slow',
  'held',
]);
export const COOKIE_NAME = 'offscreen_fixture_session';
export const COUNT_KEYS = Object.freeze(['me', 'unexpected']);
/** Longer than the 10 s server deadline; a held valid response is released after about 3 s. */
export const SLOW_MS = 11_000;
export const HELD_MS = 3_000;

export function parseFixtureArgs(argv) {
  const out = {
    mode: 'normal',
    cookieA: '',
    cookieB: '',
    otherHost: '',
    port: 3001,
  };
  const keys = {
    mode: 'mode',
    'cookie-a': 'cookieA',
    'cookie-b': 'cookieB',
    'other-host': 'otherHost',
    port: 'port',
  };
  for (const arg of argv) {
    const m = /^--(mode|cookie-a|cookie-b|other-host|port)=(.*)$/.exec(arg);
    if (!m) throw new Error('fixture: unknown argument');
    out[keys[m[1]]] = m[1] === 'port' ? Number(m[2]) : m[2];
  }
  if (!MODES.includes(out.mode)) throw new Error('fixture: invalid mode');
  if (!out.cookieA || !out.cookieB || out.cookieA === out.cookieB)
    throw new Error('fixture: two distinct cookies are required');
  if (out.mode === 'redirect' && !out.otherHost)
    throw new Error('fixture: redirect requires other-host');
  if (!Number.isInteger(out.port) || out.port < 0 || out.port > 65535)
    throw new Error('fixture: invalid port');
  return out;
}

/** Distinct synthetic identity per cookie; the cookie value is never echoed. */
export function viewerFor(label) {
  return {
    id: `fixture-${label}`,
    name: `Fixture ${label.toUpperCase()}`,
    email: `${label}@fixture.invalid`,
  };
}

/** Create (not listen) the fixture; `delays` overrides the slow/held durations for unit tests. */
export function createFixture(
  config,
  delays = { slow: SLOW_MS, held: HELD_MS },
) {
  const counts = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
  const labelFor = (header) => {
    const cookies = String(header ?? '').split(/;\s*/);
    if (cookies.includes(`${COOKIE_NAME}=${config.cookieA}`)) return 'a';
    if (cookies.includes(`${COOKIE_NAME}=${config.cookieB}`)) return 'b';
    return null;
  };
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://fixture');
    if (pathname === '/__counts' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(counts));
      return;
    }
    if (pathname !== '/api/me' || req.method !== 'GET') {
      counts.unexpected += 1;
      res.writeHead(404).end();
      return;
    }
    counts.me += 1;
    const label = labelFor(req.headers.cookie);
    if (!label) return void res.writeHead(401).end();
    const reply = (status, body) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(body));
    };
    switch (config.mode) {
      case 'unavailable':
        return void res.writeHead(503).end();
      case 'invalid':
        return reply(200, { id: '', name: 'x', email: 'x' });
      case 'redirect':
        return void res
          .writeHead(302, { location: `http://${config.otherHost}/api/me` })
          .end();
      case 'slow':
        return void setTimeout(() => reply(200, viewerFor(label)), delays.slow);
      case 'held':
        return void setTimeout(() => reply(200, viewerFor(label)), delays.held);
      default:
        return reply(200, viewerFor(label));
    }
  });
  return { server, counts };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = parseFixtureArgs(process.argv.slice(2));
  createFixture(config).server.listen(config.port, '0.0.0.0');
}

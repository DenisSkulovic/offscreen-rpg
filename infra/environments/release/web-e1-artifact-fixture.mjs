#!/usr/bin/env node
/**
 * Synthetic game-API fixture for the NEXT-E1-20 T03 packaged-artifact qualification (Q3).
 *
 * Not a production transport and not a real API/session impersonation: a tiny Node HTTP server that exists only
 * inside an owned disposable container. Listens on 3001. Records counts by safe path class only (never headers,
 * cookies or bodies). Mode comes from argv: `--mode=normal|redirect|delay|denied|unmarked`, `--tag=<player tag>`,
 * `--cookie=<synthetic cookie value>`, `--marker=<response marker>`, `--other-host=<redirect host>`.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const MODES = Object.freeze(['normal', 'redirect', 'delay', 'denied', 'unmarked']);
export const MARKER_HEADER = 'x-offscreen-fixture-marker';
export const COOKIE_NAME = 'offscreen_fixture_session';
export const PLAYER_TAG_HEADER = 'x-offscreen-player-tag';
export const DELAY_MS = 6_000;

export function parseFixtureArgs(argv) {
  const out = { mode: 'normal', tag: '', cookie: '', marker: '', otherHost: '', port: 3001 };
  for (const arg of argv) {
    const m = /^--(mode|tag|cookie|marker|other-host|port)=(.*)$/.exec(arg);
    if (!m) throw new Error('fixture: unknown argument');
    const key = m[1] === 'other-host' ? 'otherHost' : m[1];
    out[key] = key === 'port' ? Number(m[2]) : m[2];
  }
  if (!MODES.includes(out.mode)) throw new Error('fixture: invalid mode');
  if (!out.tag || !out.cookie || !out.marker) throw new Error('fixture: tag, cookie and marker are required');
  if (!Number.isInteger(out.port) || out.port < 0 || out.port > 65535) throw new Error('fixture: invalid port');
  return out;
}

function classify(pathname) {
  if (pathname === '/api/web/v1/me') return 'me';
  if (pathname === '/api/web/v1/stories') return 'stories';
  if (pathname === '/api/web/v1/drafts') return 'drafts';
  return 'unexpected';
}

/** Create (not listen) the fixture server; `counts` is a plain object of path class -> number. */
export function createFixture(config) {
  const counts = { me: 0, stories: 0, drafts: 0, unexpected: 0, refused: 0 };
  const server = createServer((req, res) => {
    const cls = req.method === 'GET' ? classify(new URL(req.url, 'http://fixture').pathname) : 'unexpected';
    counts[cls] += 1;
    if (req.url === '/__counts' && req.method === 'GET') {
      counts.unexpected -= 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(counts));
      return;
    }
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
      res.end(JSON.stringify(body));
    };
    const marked = config.mode === 'unmarked' ? {} : { [MARKER_HEADER]: config.marker };
    if (cls === 'unexpected') { counts.refused += 1; return send(404, { error: 'unexpected' }, marked); }
    if (config.mode === 'redirect') {
      res.writeHead(302, { location: `http://${config.otherHost}:3001${req.url}`, ...marked });
      return res.end();
    }
    if (config.mode === 'denied') return send(403, { error: 'denied' }, marked);
    const cookies = String(req.headers.cookie ?? '');
    const authed = cookies.split(/;\s*/).includes(`${COOKIE_NAME}=${config.cookie}`);
    const respond = () => {
      if (cls === 'me') {
        return authed
          ? send(200, { id: `fixture-${config.tag}`, name: `Player ${config.tag}`, email: `${config.tag}@fixture.invalid` }, { ...marked, [PLAYER_TAG_HEADER]: config.tag })
          : send(401, { error: 'unauthenticated' }, marked);
      }
      if (req.headers[PLAYER_TAG_HEADER] !== config.tag && !authed) return send(401, { error: 'unauthenticated' }, marked);
      return cls === 'stories' ? send(200, { items: [], nextBefore: null }, marked) : send(200, { items: [], nextCursor: null }, marked);
    };
    if (config.mode === 'delay') {
      res.writeHead(200, { 'content-type': 'application/json', ...marked });
      res.write('{"items":[');
      setTimeout(() => { try { res.end(']}'); } catch { /* peer gone */ } }, DELAY_MS).unref();
      return;
    }
    return respond();
  });
  return { server, counts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = parseFixtureArgs(process.argv.slice(2));
  const { server } = createFixture(config);
  server.listen(config.port, '0.0.0.0');
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
}

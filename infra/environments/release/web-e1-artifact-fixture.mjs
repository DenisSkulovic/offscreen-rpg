#!/usr/bin/env node
/**
 * Synthetic game-API fixture for the NEXT-E1-20 T03 packaged-artifact qualification (Q3).
 *
 * Not a production transport and not a real API/session impersonation: a tiny Node HTTP server that exists only
 * inside an owned disposable container. Listens on 3001. Records counts by safe path class only (never headers,
 * cookies or bodies). It speaks the actual v1 wire contract that `apps/web/src/server/nest-reader.ts` enforces:
 * `X-Offscreen-Web-Protocol: 1` on every marked response and `X-Offscreen-Owner: v1.player.<64 hex>` on admitted
 * successes only (never on a refusal). Mode comes from argv:
 * `--mode=normal|redirect|delay|denied|unmarked|ownerless`, `--tag=<v1.player.64hex>`, `--cookie=<synthetic cookie>`,
 * `--canary=<synthetic private canary rendered as the viewer name>`, `--other-host=<redirect host>`, `--port=<n>`.
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const MODES = Object.freeze([
  'normal',
  'redirect',
  'delay',
  'denied',
  'unmarked',
  'ownerless',
]);
export const PROTOCOL_HEADER = 'x-offscreen-web-protocol';
export const OWNER_HEADER = 'x-offscreen-owner';
export const COOKIE_NAME = 'offscreen_fixture_session';
export const TAG_PATTERN = /^v1\.player\.[0-9a-f]{64}$/;
export const DELAY_MS = 6_000; // beyond the 5 s guardedFetch deadline of nest-reader
export const COUNT_KEYS = Object.freeze([
  'me',
  'stories',
  'drafts',
  'unexpected',
  'refused',
  'delayed',
]);

export function parseFixtureArgs(argv) {
  const out = {
    mode: 'normal',
    tag: '',
    cookie: '',
    canary: '',
    otherHost: '',
    port: 3001,
  };
  for (const arg of argv) {
    const m = /^--(mode|tag|cookie|canary|other-host|port)=(.*)$/.exec(arg);
    if (!m) throw new Error('fixture: unknown argument');
    const key = m[1] === 'other-host' ? 'otherHost' : m[1];
    out[key] = key === 'port' ? Number(m[2]) : m[2];
  }
  if (!MODES.includes(out.mode)) throw new Error('fixture: invalid mode');
  if (!out.tag || !out.cookie || !out.canary)
    throw new Error('fixture: tag, cookie and canary are required');
  if (!TAG_PATTERN.test(out.tag))
    throw new Error('fixture: invalid player tag');
  if (out.mode === 'redirect' && !out.otherHost)
    throw new Error('fixture: redirect requires other-host');
  if (!Number.isInteger(out.port) || out.port < 0 || out.port > 65535)
    throw new Error('fixture: invalid port');
  return out;
}

function classify(pathname) {
  if (pathname === '/api/web/v1/me') return 'me';
  if (pathname === '/api/web/v1/stories') return 'stories';
  if (pathname === '/api/web/v1/drafts') return 'drafts';
  return 'unexpected';
}

/** Stable synthetic identity for a binding; the private canary is the viewer name Stories renders. */
export function viewerFor(config) {
  const slug = config.tag.slice(-8);
  return {
    id: `fixture-${slug}`,
    name: `Player ${config.canary}`,
    email: `${slug}@fixture.invalid`,
  };
}

/** Create (not listen) the fixture server (`delayMs` is a unit-test override of the delay-mode body delay); `counts` is a plain object of path class -> number. */
export function createFixture(config) {
  const counts = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    if (url.pathname === '/__counts' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(counts));
      return;
    }
    const cls = req.method === 'GET' ? classify(url.pathname) : 'unexpected';
    counts[cls] += 1;
    const marked = config.mode === 'unmarked' ? {} : { [PROTOCOL_HEADER]: '1' };
    const admitted =
      config.mode === 'ownerless' ? {} : { [OWNER_HEADER]: config.tag };
    const base = {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...marked,
    };
    const refuse = (status, body) => {
      counts.refused += 1;
      res.writeHead(status, base); // a refusal never carries an owner header
      res.end(JSON.stringify(body));
    };
    if (cls === 'unexpected') return refuse(404, { error: 'unexpected' });
    if (config.mode === 'redirect') {
      res.writeHead(302, {
        location: `http://${config.otherHost}:3001${req.url}`,
        ...marked,
      });
      return res.end();
    }
    if (config.mode === 'denied') return refuse(403, { error: 'denied' });
    const cookieOk = String(req.headers.cookie ?? '')
      .split(/;\s*/)
      .includes(`${COOKIE_NAME}=${config.cookie}`);
    if (!cookieOk) return refuse(401, { error: 'unauthenticated' });
    if (cls === 'me') {
      res.writeHead(200, { ...base, ...admitted });
      return res.end(JSON.stringify(viewerFor(config)));
    }
    // Ordinary lists require BOTH the matching cookie and the exact expected owner tag.
    if (req.headers[OWNER_HEADER] !== config.tag)
      return refuse(409, { code: 'web_owner_changed' });
    const body =
      cls === 'stories'
        ? '{"items":[],"nextBefore":null}'
        : '{"items":[],"nextCursor":null}';
    if (config.mode === 'delay') {
      // Valid marked response with the correct owner and valid eventual JSON; only the body is late.
      counts.delayed += 1;
      res.writeHead(200, { ...base, ...admitted });
      res.flushHeaders();
      res.write(body.slice(0, -1));
      setTimeout(() => {
        try {
          res.end('}');
        } catch {
          /* peer gone */
        }
      }, config.delayMs ?? DELAY_MS).unref();
      return;
    }
    res.writeHead(200, { ...base, ...admitted });
    return res.end(body);
  });
  return { server, counts };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = parseFixtureArgs(process.argv.slice(2));
  const { server } = createFixture(config);
  server.listen(config.port, '0.0.0.0');
  for (const sig of ['SIGTERM', 'SIGINT'])
    process.on(sig, () => server.close(() => process.exit(0)));
}

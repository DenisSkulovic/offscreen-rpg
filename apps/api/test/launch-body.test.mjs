import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createApp } from '../dist/src/app.js';
import { createAuth } from '@offscreen/authn';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const LAUNCH_ID = '00000000-0000-4000-8000-000000000001';
const ROUTES = [
  ['POST', '/api/stories/launch-quotes'],
  ['PUT', `/api/stories/launches/${LAUNCH_ID}`],
];
const HEADERS = {
  origin: ORIGIN,
  'content-type': 'application/json',
  cookie: 'better-auth.session_token=present',
};

/** Probe handlers stand where the controllers will; they count what reaches them. */
async function withApp(run) {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'launch-body-only-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, auth, ORIGIN);
  const server = app.getHttpAdapter().getInstance();
  const seen = [];
  const probe = (request, response) => {
    seen.push(request.body);
    response.json({
      premiseUnits: request.body?.selection?.premise.length ?? 0,
    });
  };
  server.post('/api/stories/launch-quotes', probe);
  server.put('/api/stories/launches/:launchId', probe);
  server.post('/api/other', probe);
  await app.listen(0, '127.0.0.1');
  try {
    return await run(await app.getUrl(), seen);
  } finally {
    await app.close();
  }
}

async function problem(response, status, code) {
  assert.equal(response.status, status);
  assert.match(
    response.headers.get('content-type'),
    /^application\/problem\+json/,
  );
  assert.equal((await response.json()).code, code);
}

/** Every string at its FSX §4.2 bound, each unit as a six byte escape. */
function maximalBody() {
  const units = (n) => '\u0000'.repeat(n);
  return JSON.stringify({
    selection: {
      kind: 'custom',
      premise: units(24_000),
      references: Array.from({ length: 4 }, () => ({
        collectionId: LAUNCH_ID,
        edition: Number.MAX_SAFE_INTEGER,
      })),
    },
    settings: {
      text: [units(1_000), ...Array.from({ length: 4 }, () => units(500))],
      tags: Array.from({ length: 14 }, () => units(40)),
      structure: 'x'.repeat(1_200),
    },
    quoteToken: 'x'.repeat(1_300),
  });
}

test('API-12 the maximal valid launch body parses on both routes', async () => {
  const body = maximalBody();
  assert.ok(body.length > 168_000 && body.length < 256 * 1024);
  await withApp(async (url) => {
    for (const [method, path] of ROUTES) {
      const response = await fetch(`${url}${path}`, {
        method,
        headers: HEADERS,
        body,
      });
      assert.equal(response.status, 200, path);
      assert.deepEqual(await response.json(), { premiseUnits: 24_000 });
    }
  });
});

test('API-12 oversize, compressed, wrong media type and malformed bodies are refused', async () => {
  await withApp(async (url, seen) => {
    for (const [method, path] of ROUTES) {
      const send = (body, headers = {}) =>
        fetch(`${url}${path}`, {
          method,
          headers: { ...HEADERS, ...headers },
          body,
        });
      await problem(
        await send(JSON.stringify({ filler: 'x'.repeat(256 * 1024) })),
        413,
        'body_too_large',
      );
      await problem(
        await send(gzipSync('{}'), { 'content-encoding': 'gzip' }),
        415,
        'unsupported_media_type',
      );
      await problem(
        await send('{}', { 'content-type': 'text/plain' }),
        415,
        'unsupported_media_type',
      );
      await problem(await send('{"secret-canary'), 400, 'invalid_request');
    }
    assert.equal(seen.length, 0);
  });
});

test('API-13 no session cookie is 401 before the body is parsed', async () => {
  await withApp(async (url, seen) => {
    for (const [method, path] of ROUTES) {
      for (const cookie of [
        undefined,
        'theme=dark',
        'better-auth.session_token=',
      ]) {
        for (const body of [
          '{"not json',
          JSON.stringify({ filler: 'x'.repeat(300_000) }),
        ]) {
          const response = await fetch(`${url}${path}`, {
            method,
            headers: {
              origin: ORIGIN,
              'content-type': 'application/json',
              ...(cookie && { cookie }),
            },
            body,
          });
          await problem(response, 401, 'unauthenticated');
        }
      }
    }
    assert.equal(seen.length, 0);
  });
});

test('API-13 a prefixed secure session cookie passes the precheck', async () => {
  await withApp(async (url) => {
    const response = await fetch(`${url}/api/stories/launch-quotes`, {
      method: 'POST',
      headers: {
        ...HEADERS,
        cookie: '__Secure-offscreen-x1.session_token=present',
      },
      body: '{}',
    });
    assert.equal(response.status, 200);
  });
});

test('API-12 every other route keeps the 64 KiB parser', async () => {
  await withApp(async (url, seen) => {
    for (const path of ['/api/other', '/api/stories/launch-quotes/']) {
      const response = await fetch(`${url}${path}`, {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({ filler: 'x'.repeat(65 * 1024) }),
      });
      await problem(response, 413, 'body_too_large');
    }
    assert.equal(seen.length, 0);
  });
});

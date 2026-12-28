import assert from 'node:assert/strict';
import { test } from 'vitest';
import { RATE_LIMITS } from '../../src/http/limits/rate-limit.rules.js';
import { COOKIE, ORIGIN, signedIn, withApp } from '../fixtures/api-app.js';

test('API-18 API-43 an unexpected session failure is a sanitized 500', async () => {
  const lookup = () =>
    Promise.reject(new Error('postgres://leaked credential'));
  await withApp({ lookup }, async ({ fetch, url }) => {
    const response = await fetch(`${url}/api/me`, {
      headers: { cookie: 'session=1' },
    });
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes('leaked'));
  });
});

test('API-10 API-17 only the three admitted native operations reach Better Auth', async () => {
  await withApp({}, async ({ fetch, url }) => {
    const admitted: [string, string, Record<string, string>, string | null][] =
      [
        [
          'POST',
          '/api/auth/sign-in/social',
          { origin: ORIGIN, 'content-type': 'application/json' },
          '{"provider":"github"}',
        ],
        ['POST', '/api/auth/sign-out', { origin: ORIGIN }, null],
        ['GET', '/api/auth/callback/github', {}, null],
      ];
    for (const [method, path, headers, body] of admitted) {
      const response = await fetch(`${url}${path}`, { method, headers, body });
      assert.notEqual(response.status, 404, `${method} ${path}`);
    }
    for (const [method, path] of [
      ['GET', '/api/auth/get-session'],
      ['GET', '/api/auth/ok'],
      ['POST', '/api/auth/sign-out/'],
      ['POST', '/api/auth/Sign-Out'],
      ['GET', '/api/auth/sign-out'],
      ['HEAD', '/api/auth/callback/github'],
      ['HEAD', '/api/me'],
    ] as const) {
      const response = await fetch(`${url}${path}`, {
        method,
        headers: { origin: ORIGIN },
      });
      assert.equal(response.status, 404, `${method} ${path}`);
    }
  });
});

test('API-88 a failed or refused GitHub callback, also one over the limit, leads to the sign-in page', async () => {
  await withApp({}, async ({ fetch, url }) => {
    // The store answers nothing, so the lookup of the state fails; then the limit is reached.
    for (let sent = 0; sent <= RATE_LIMITS.authPerAddress; sent += 1) {
      const response = await fetch(`${url}/api/auth/callback/github?state=s`, {
        redirect: 'manual',
      });
      assert.equal(response.status, 302, String(sent));
      assert.match(
        response.headers.get('location') ?? '',
        /\/sign-in\?error=signin$/,
        String(sent),
      );
    }
    const other = await fetch(`${url}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: '{"provider":"github","scopes":["repo"]}',
    });
    assert.equal(other.status, 400);
    assert.equal(
      other.headers.get('content-type'),
      'application/problem+json; charset=utf-8',
    );
  });
});

test('API-12 oversized sign-in body is refused before the SDK', async () => {
  await withApp({}, async ({ fetch, url }) => {
    const response = await fetch(`${url}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ filler: 'x'.repeat(70_000) }),
    });
    assert.equal(response.status, 413);
  });
});

test.todo('API-98 a sign-in and a sign-out refuse an encoded body');

test.each([
  { tags: {}, status: 428, code: 'web_owner_required' },
  {
    tags: { 'x-offscreen-owner': 'nonsense' },
    status: 400,
    code: 'web_owner_malformed',
  },
  {
    tags: { 'x-offscreen-owner': `v1.player.${'0'.repeat(64)}` },
    status: 409,
    code: 'web_owner_changed',
  },
])(
  'API-100 a sign-out refused for its tag answers $code, as every other route',
  async ({ tags, status, code }) => {
    await withApp({ lookup: signedIn }, async ({ fetch, url }) => {
      const response = await fetch(`${url}/api/auth/sign-out`, {
        method: 'POST',
        headers: { origin: ORIGIN, cookie: COOKIE, ...tags },
      });
      assert.equal(response.status, status);
      assert.partialDeepStrictEqual(await response.json(), { code });
      assert.deepEqual(response.headers.getSetCookie(), []);
    });
  },
);

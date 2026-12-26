import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ORIGIN, withApp } from '../fixtures/api-app.js';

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

test.todo(
  'API-88 a failed or refused GitHub callback leads to a page that says so',
);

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

test.todo(
  'API-100 a sign-out refused for its tag answers as every other route',
);

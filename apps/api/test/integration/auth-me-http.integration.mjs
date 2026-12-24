import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createApp } from '../../dist/src/app.js';
import { createAuthnServices } from '@offscreen/authn';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'auth-me-http-only-placeholder-secret-12';

const database = {
  close: async () => {
    void 0;
  },
  db: {},
};

function testAuth() {
  return createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
}

async function withServedApp(run) {
  const { auth, sessions } = testAuth();
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const { fetch, url: origin } = await inMemory(app);
  try {
    return await run({ fetch, origin });
  } finally {
    await app.close();
  }
}

test('API-18 API-43 an unexpected session failure is a sanitized 500', async () => {
  const { auth, sessions } = testAuth();
  const getSession = mock.method(auth.api, 'getSession', async () => {
    throw new Error('postgres://leaked credential');
  });
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const { fetch, url: origin } = await inMemory(app);
  try {
    const response = await fetch(`${origin}/api/me`, {
      headers: { cookie: 'session=1' },
    });
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes('leaked'));
  } finally {
    getSession.mock.restore();
    await app.close();
  }
});

test('API-10 API-17 only the three admitted native operations reach Better Auth', async () => {
  await withServedApp(async ({ fetch, origin }) => {
    const sameOrigin = { origin: ORIGIN, 'content-type': 'application/json' };
    for (const [method, path, headers, body] of [
      ['POST', '/api/auth/sign-in/social', sameOrigin, '{"provider":"github"}'],
      ['POST', '/api/auth/sign-out', { origin: ORIGIN }, undefined],
      ['GET', '/api/auth/callback/github', {}, undefined],
    ]) {
      const response = await fetch(`${origin}${path}`, {
        method,
        headers,
        body,
        redirect: 'manual',
      });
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
    ]) {
      const response = await fetch(`${origin}${path}`, {
        method,
        headers: { origin: ORIGIN },
        redirect: 'manual',
      });
      assert.equal(response.status, 404, `${method} ${path}`);
    }
  });
});

test('API-12 oversized sign-in body is refused before the SDK', async () => {
  await withServedApp(async ({ fetch, origin }) => {
    const response = await fetch(`${origin}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ filler: 'x'.repeat(70_000) }),
    });
    assert.equal(response.status, 413);
  });
});

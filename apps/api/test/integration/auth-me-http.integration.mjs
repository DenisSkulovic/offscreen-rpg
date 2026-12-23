import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createApp } from '../../dist/src/app.js';
import {
  APIError,
  createAuthnServices,
  deriveOwnerTag,
} from '@offscreen/authn';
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

test('API-18 anonymous GET /api/me returns 401', async () => {
  await withServedApp(async ({ fetch, origin }) => {
    const response = await fetch(`${origin}/api/me`);
    assert.equal(response.status, 401);
  });
});

test('API-22 valid session returns safe user DTO', async () => {
  const { auth, sessions } = testAuth();
  const getSession = mock.method(auth.api, 'getSession', async () => ({
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
    },
    session: { id: 'session-1' },
  }));
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const { fetch, url: origin } = await inMemory(app);
  try {
    const response = await fetch(`${origin}/api/me`, {
      headers: {
        cookie: 'session=valid',
        'x-offscreen-actor-id': 'forged-user',
      },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: deriveOwnerTag(auth.ownerTagKey, 'user-1', 'session-1'),
    });
    assert.equal(getSession.mock.callCount(), 1);
  } finally {
    getSession.mock.restore();
    await app.close();
  }
});

test('API-18 API-43 known storage failure produces sanitized 503 and an unexpected one sanitized 500', async () => {
  const { auth, sessions } = testAuth();
  const getSession = mock.method(auth.api, 'getSession', async () => {
    throw APIError.from('INTERNAL_SERVER_ERROR', {
      code: 'FAILED_TO_GET_SESSION',
      message: 'postgres://leaked credential',
    });
  });
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const { fetch, url: origin } = await inMemory(app);
  try {
    const response = await fetch(`${origin}/api/me`, {
      headers: { cookie: 'session=1' },
    });
    assert.equal(response.status, 503);
    const body = await response.text();
    assert.ok(!body.includes('postgres'));
    assert.ok(!body.includes('leaked'));
  } finally {
    getSession.mock.restore();
    await app.close();
  }
});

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

test('API-10 retired protocol routes cannot execute', async () => {
  await withServedApp(async ({ fetch, origin }) => {
    for (const path of [
      '/api/web/v1/player/me',
      '/api/session/renew',
      '/api/terminal-auth/pair',
    ]) {
      const response = await fetch(`${origin}${path}`, {
        headers: { cookie: 'session=1' },
      });
      assert.equal(response.status, 404, path);
    }
  });
});

test('API-11 mutations from invalid origins are refused', async () => {
  await withServedApp(async ({ fetch, origin }) => {
    const response = await fetch(`${origin}/api/me`, {
      method: 'POST',
      headers: {
        origin: 'http://evil.example',
        'content-type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(response.status, 403);
    const { code, status } = await response.json();
    assert.deepEqual({ code, status }, { code: 'invalid_origin', status: 403 });
  });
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

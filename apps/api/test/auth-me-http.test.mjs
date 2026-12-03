import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createApp } from '../dist/src/app.js';
import { createAuth } from '../dist/src/modules/auth/auth.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'auth-me-http-only-placeholder-secret-12';

const database = { close: async () => {}, db: {} };

function testAuth() {
  return createAuth(database, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
}

async function withListeningApp(run) {
  const auth = testAuth();
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  try {
    return await run(app, auth);
  } finally {
    await app.close();
  }
}

test('anonymous GET /api/me returns 401', async () => {
  await withListeningApp(async (app) => {
    const origin = await app.getUrl();
    const response = await fetch(`${origin}/api/me`);
    assert.equal(response.status, 401);
  });
});

test('valid session returns safe user DTO', async () => {
  const auth = testAuth();
  const getSession = mock.method(auth.api, 'getSession', async () => ({
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
    },
  }));
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  try {
    const origin = await app.getUrl();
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
    });
    assert.equal(getSession.mock.callCount(), 1);
  } finally {
    getSession.mock.restore();
    await app.close();
  }
});

test('backend failure produces sanitized 503', async () => {
  const auth = testAuth();
  const getSession = mock.method(auth.api, 'getSession', async () => {
    throw new Error('postgres://leaked credential');
  });
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  try {
    const origin = await app.getUrl();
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

test('retired protocol routes cannot execute', async () => {
  await withListeningApp(async (app) => {
    const origin = await app.getUrl();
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

test('mutations from invalid origins are refused', async () => {
  await withListeningApp(async (app) => {
    const origin = await app.getUrl();
    const response = await fetch(`${origin}/api/me`, {
      method: 'POST',
      headers: {
        origin: 'http://evil.example',
        'content-type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { code: 'invalid_origin' });
  });
});

test('native Better Auth handler is reachable', async () => {
  await withListeningApp(async (app) => {
    const origin = await app.getUrl();
    const response = await fetch(`${origin}/api/auth/get-session`, {
      headers: { cookie: 'session=probe' },
    });
    assert.notEqual(response.status, 404);
  });
});
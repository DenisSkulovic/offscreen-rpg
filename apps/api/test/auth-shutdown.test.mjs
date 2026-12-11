import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createApp } from '../dist/src/app.js';
import { createAuth } from '@offscreen/authn';
import { AuthOperations } from '../dist/src/modules/auth/auth-operations.js';

const ORIGIN = 'http://localhost:3000';

function gate() {
  let release;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
}

async function harness(configure) {
  const events = [];
  const database = {
    db: {},
    checkConnection: async () => {
      void 0;
    },
    close: async () => void events.push('db.close'),
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'auth-shutdown-placeholder-secret-1234567',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  configure(auth, events);
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  return { app, events, url: await app.getUrl() };
}

const started = (events, name) =>
  new Promise((resolve) => {
    const timer = setInterval(() => {
      if (events.includes(name)) {
        clearInterval(timer);
        resolve();
      }
    }, 5);
  });

test('API-58 close waits for a held auth handler even after the client disconnects', async () => {
  const held = gate();
  const { app, events, url } = await harness((auth, events) => {
    mock.method(auth, 'handler', async () => {
      events.push('handler.start');
      await held.promise;
      events.push('handler.settled');
      return new Response('ok');
    });
  });
  const controller = new AbortController();
  const request = fetch(`${url}/api/auth/sign-out`, {
    method: 'POST',
    signal: controller.signal,
  }).catch(() => 'aborted');
  await started(events, 'handler.start');
  controller.abort();
  assert.equal(await request, 'aborted');
  const closing = app.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(
    !events.includes('db.close'),
    'database must stay open under a live borrower',
  );
  held.release();
  await closing;
  assert.deepEqual(events.slice(-2), ['handler.settled', 'db.close']);
});

test('API-58 close waits for a held session lookup behind the guard', async () => {
  const held = gate();
  const { app, events, url } = await harness((auth, events) => {
    mock.method(auth.api, 'getSession', async () => {
      events.push('session.start');
      await held.promise;
      events.push('session.settled');
      return null;
    });
  });
  const controller = new AbortController();
  const request = fetch(`${url}/api/me`, { signal: controller.signal }).catch(
    () => 'aborted',
  );
  await started(events, 'session.start');
  controller.abort();
  await request;
  const closing = app.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(!events.includes('db.close'));
  held.release();
  await closing;
  assert.deepEqual(events.slice(-2), ['session.settled', 'db.close']);
});

test('API-57 API-58 once admission closes, readiness and new auth work answer 503 and nothing is started', async () => {
  const { app, events, url } = await harness((auth, events) => {
    mock.method(auth, 'handler', async () => {
      events.push('handler.start');
      return new Response('ok');
    });
    mock.method(auth.api, 'getSession', async () => {
      events.push('session.start');
      return null;
    });
  });
  // The hook Nest runs first on shutdown, before it stops the HTTP server.
  app.get(AuthOperations).beforeApplicationShutdown();
  const mount = await fetch(`${url}/api/auth/sign-out`, { method: 'POST' });
  const me = await fetch(`${url}/api/me`);
  assert.equal(mount.status, 503);
  assert.equal(me.status, 503);
  assert.equal((await fetch(`${url}/healthz/ready`)).status, 503);
  assert.equal((await fetch(`${url}/healthz/live`)).status, 200);
  assert.ok(
    !events.includes('handler.start') && !events.includes('session.start'),
  );
  await app.close();
});

test('API-41 API-58 an auth handler failure is an error response, not a stuck operation', async () => {
  const { app, events, url } = await harness((auth) => {
    mock.method(auth, 'handler', async () => {
      throw new Error('boom');
    });
  });
  const response = await fetch(`${url}/api/auth/sign-out`, { method: 'POST' });
  assert.equal(response.status, 500);
  await app.close();
  assert.deepEqual(events, ['db.close']);
});

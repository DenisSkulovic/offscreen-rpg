import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { AuthOperations } from '../../src/modules/auth/auth-operations.state.js';
import {
  authnOver,
  database,
  ORIGIN,
  type Lookup,
} from '../fixtures/api-app.js';
import { inMemory, settle } from '../fixtures/in-memory.js';

function gate() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return {
    promise,
    release: () => {
      release();
    },
  };
}

/** The app with its session lookup and its native handler stood in, and what happened, in order. */
async function harness(
  parts: (events: string[]) => {
    handler?: () => Promise<Response>;
    getSession?: Lookup;
  },
) {
  const events: string[] = [];
  const over = database({
    close: () => {
      events.push('db.close');
      return Promise.resolve();
    },
  });
  const { handler, getSession } = parts(events);
  const authn = authnOver(over.db, getSession);
  if (handler) {
    vi.spyOn(authn.auth, 'handler').mockImplementation(handler);
  }
  const app = await createApp(over, authn, ORIGIN);
  return { app, events, ...(await inMemory(app)) };
}

async function started(events: string[], name: string) {
  while (!events.includes(name)) {
    await settle();
  }
}

test('API-58 close waits for a held auth handler even after the client disconnects', async () => {
  const held = gate();
  const { app, events, fetch, url } = await harness((events) => ({
    handler: async () => {
      events.push('handler.start');
      await held.promise;
      events.push('handler.settled');
      return new Response('ok');
    },
  }));
  const controller = new AbortController();
  const request = fetch(`${url}/api/auth/sign-out`, {
    method: 'POST',
    signal: controller.signal,
  }).catch(() => 'aborted');
  await started(events, 'handler.start');
  controller.abort();
  assert.equal(await request, 'aborted');
  const closing = app.close();
  await settle();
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
  const { app, events, fetch, url } = await harness((events) => ({
    getSession: async () => {
      events.push('session.start');
      await held.promise;
      events.push('session.settled');
      return null;
    },
  }));
  const controller = new AbortController();
  const request = fetch(`${url}/api/me`, { signal: controller.signal }).catch(
    () => 'aborted',
  );
  await started(events, 'session.start');
  controller.abort();
  await request;
  const closing = app.close();
  await settle();
  assert.ok(!events.includes('db.close'));
  held.release();
  await closing;
  assert.deepEqual(events.slice(-2), ['session.settled', 'db.close']);
});

test('API-57 API-58 once admission closes, readiness and new auth work answer 503 and nothing is started', async () => {
  const { app, events, fetch, url } = await harness((events) => ({
    handler: () => {
      events.push('handler.start');
      return Promise.resolve(new Response('ok'));
    },
    getSession: () => {
      events.push('session.start');
      return Promise.resolve(null);
    },
  }));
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
  const { app, events, fetch, url } = await harness(() => ({
    handler: () => Promise.reject(new Error('boom')),
  }));
  const response = await fetch(`${url}/api/auth/sign-out`, { method: 'POST' });
  assert.equal(response.status, 500);
  await app.close();
  assert.deepEqual(events, ['db.close']);
});

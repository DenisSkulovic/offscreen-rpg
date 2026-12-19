import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createLocalInspection } from '../dist/src/bootstrap/local-inspection.js';
import { readPreviewSubscriberUrl } from '../dist/src/config/env.schema.js';
import { ID, withApp } from './fixtures/library-app.mjs';

const { process, URL } = globalThis;

const STEPS = `dev/stories/${ID}/steps`;
const DEV_PATHS = ['dev/capabilities', STEPS];

/** The app as the local development entries build it. */
const withLocalApp = (options, run) =>
  withApp({ ...options, localInspection: createLocalInspection() }, run);

const step = { number: 1, status: 'published' };
const dev = (listSteps, inspectors = ['user-1']) => ({
  inspection: {
    listSteps,
    preview: async () => ({ refused: 'not_found' }),
  },
  inspectors,
});

test('API-3 the dev routes exist only with a development inspection', async () => {
  for (const story of [undefined, {}]) {
    await withLocalApp({ story }, async (get) => {
      for (const path of DEV_PATHS) {
        assert.equal((await get(path)).status, 404);
      }
    });
  }
  await withApp({ story: { dev: dev(async () => []) } }, async (get) => {
    for (const path of DEV_PATHS) {
      assert.equal((await get(path)).status, 404);
    }
  });
});

test('API-2 the release entry refuses either inspection setting before connecting', () => {
  // Reports any connection attempt, even one whose error startup would swallow.
  const noConnections = `data:text/javascript,${encodeURIComponent(`
    import net from 'node:net';
    net.Socket.prototype.connect = () => {
      process.stderr.write('SOCKET-CONNECT-SENTINEL');
      throw new Error('SOCKET-CONNECT-SENTINEL');
    };
  `)}`;
  const entry = fileURLToPath(new URL('../dist/src/main.js', import.meta.url));
  for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
    for (const value of ['', 'forged-value']) {
      const child = spawnSync(
        process.execPath,
        ['--import', noConnections, entry],
        {
          env: {
            OFFSCREEN_DEPLOYMENT: 'development-poc',
            API_PORT: 'not-a-port',
            DATABASE_URL: 'not-a-url',
            [name]: value,
          },
          encoding: 'utf8',
          timeout: 10_000,
        },
      );
      assert.equal(child.signal, null);
      assert.equal(child.status, 1);
      assert.equal(
        child.stderr,
        'API release inspection configuration refused\n',
      );
      assert.equal(child.stdout, '');
    }
  }
});

test('API-3 API-5 the preview subscriber is a separate user of development-poc only', () => {
  const env = {
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    REDIS_URL: 'redis://hints:x@127.0.0.1:6379',
    PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://preview:x@127.0.0.1:6379',
  };
  assert.equal(readPreviewSubscriberUrl(env), env.PREVIEW_SUBSCRIBER_REDIS_URL);
  assert.equal(readPreviewSubscriberUrl({}), undefined);
  for (const patch of [
    { OFFSCREEN_DEPLOYMENT: undefined },
    { OFFSCREEN_DEPLOYMENT: 'production' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: env.REDIS_URL },
    { PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://127.0.0.1:6379' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: '' },
  ]) {
    assert.throws(() => readPreviewSubscriberUrl({ ...env, ...patch }), {
      message: 'Invalid API configuration: PREVIEW_SUBSCRIBER_REDIS_URL',
    });
  }
});

test('API-26 capabilities follow the allowlist', async () => {
  for (const [inspectors, inspect] of [
    [['user-1'], true],
    [[], false],
  ]) {
    await withLocalApp(
      { story: { dev: dev(async () => [], inspectors) } },
      async (get) => {
        const response = await get('dev/capabilities');
        assert.equal(response.status, 200);
        assert.deepEqual(response.body, { inspect });
        assert.equal(
          response.headers.get('cache-control'),
          'private, no-store',
        );
      },
    );
  }
});

test('API-21 API-26 the steps are served, and a refusal is the one 404', async () => {
  let result = [step];
  await withLocalApp(
    { story: { dev: dev(async () => result) } },
    async (get) => {
      const served = await get(STEPS);
      assert.equal(served.status, 200);
      assert.deepEqual(served.body, [step]);
      assert.equal(served.headers.get('cache-control'), 'private, no-store');
      result = { refused: 'not_found' };
      const denied = await get(STEPS);
      assert.equal(denied.status, 404);
      assert.equal(denied.body.code, 'not_found');
    },
  );
});

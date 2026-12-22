import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalInspection } from '../dist/src/bootstrap/local-inspection.js';
import { readPreviewSubscriberUrl } from '../dist/src/config/env.schema.js';
import { startReleaseApi } from '../dist/src/start-release-api.js';
import { ID, withApp } from './fixtures/library-app.mjs';

const { process, TextDecoder } = globalThis;

const STEPS = `dev/stories/${ID}/steps`;
const DEV_PATHS = ['dev/capabilities', STEPS];

/** The app as the local development entries build it. */
const withLocalApp = (options, run) =>
  withApp({ ...options, localInspection: createLocalInspection() }, run);

const step = { number: 1, status: 'published' };
const dev = (listSteps, inspectors = ['user-1'], more = {}) => ({
  inspection: {
    listSteps,
    preview: async () => ({ refused: 'not_found' }),
    ...more,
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

/** The release entry with a stand-in for all it would load: what that was started with. */
async function releaseEntry(env) {
  const starts = [];
  await startReleaseApi(env, async () => ({
    startApi: async (...args) => void starts.push(args),
  }));
  return starts;
}

test('API-2 the release entry refuses either inspection setting before connecting', async (t) => {
  const written = t.mock.method(process.stderr, 'write', () => true);
  try {
    for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
      for (const value of ['', 'forged-value']) {
        process.exitCode = 0;
        written.mock.resetCalls();
        // Telemetry and every connection belong to the start, which is not even loaded.
        const starts = await releaseEntry({
          OFFSCREEN_DEPLOYMENT: 'development-poc',
          API_PORT: 'not-a-port',
          DATABASE_URL: 'not-a-url',
          [name]: value,
        });
        assert.deepEqual(starts, []);
        assert.equal(process.exitCode, 1);
        assert.deepEqual(
          written.mock.calls.map((call) => call.arguments),
          [['API release inspection configuration refused\n']],
        );
      }
    }
  } finally {
    process.exitCode = 0;
  }
});

test('API-2 API-3 the release entry adds no inspection or staff routes whatever the environment says', async () => {
  const env = {
    NODE_ENV: 'production',
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    ADMIN_DATABASE_URL: 'postgresql://game_admin_allowance:x@127.0.0.1/game',
  };
  // Only the local entries pass a second argument, which is what adds those routes.
  assert.deepEqual(await releaseEntry(env), [[env]]);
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

test('SP-147 the passage changes are served and a refusal is the one 404', async () => {
  let result = { items: [], next: undefined };
  const listChanges = async () => result;
  await withLocalApp(
    { story: { dev: dev(async () => [], ['user-1'], { listChanges }) } },
    async (get) => {
      const path = `dev/stories/${ID}/passages/1/changes`;
      assert.equal((await get(path)).status, 200);
      result = { refused: 'not_found' };
      assert.equal((await get(path)).status, 404);
    },
  );
});

test('SP-148 SP-149 the stream sends ready with the owner tag, changes and the preview in one stream', async () => {
  const events = async () =>
    (async function* () {
      yield { type: 'ready', storyId: ID, developerId: 'user-1' };
      yield { type: 'changed' };
    })();
  const preview = async () =>
    (async function* () {
      yield { from: 1, to: 2, text: 'ab' };
    })();
  await withLocalApp(
    { story: { dev: dev(async () => [], ['user-1'], { events, preview }) } },
    async (_get, owner, raw) => {
      const leave = new AbortController();
      const response = await raw(
        `dev/stories/${ID}/events?owner=${owner}&attempt=${ID}`,
        { signal: leave.signal },
      );
      assert.equal(response.status, 200);
      const decoder = new TextDecoder();
      let text = '';
      for await (const chunk of response.body) {
        text += decoder.decode(chunk, { stream: true });
        if (text.includes('"preview"') && text.includes('"changed"')) {
          break;
        }
      }
      leave.abort();
      const frames = text
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => JSON.parse(line.slice(6)));
      assert.deepEqual(frames[0], { type: 'ready', owner, storyId: ID });
      assert.ok(frames.some((f) => f.type === 'changed'));
      assert.ok(
        frames.some(
          (f) => f.type === 'preview' && f.attemptId === ID && f.text === 'ab',
        ),
      );
    },
  );
});

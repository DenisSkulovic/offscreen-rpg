import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalInspection } from '../../dist/src/host/local-inspection.module.js';
import { ID, withApp } from '../fixtures/library-app.mjs';

const { TextDecoder } = globalThis;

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

import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import type { CreateAppOptions } from '../../src/app.js';
import { createLocalInspection } from '../../src/host/local-inspection.module.js';
import type { DevInspection } from '../../src/modules/story-play/story-play.providers.js';
import { ID, withApp, type SignedInClient } from '../fixtures/library-app.js';
import { stub } from '../fixtures/stub.js';

const STEPS = `dev/stories/${ID}/steps`;
const DEV_PATHS = ['dev/capabilities', STEPS];

/** The app as the local development entries build it. */
const withLocalApp = (
  options: CreateAppOptions,
  run: (client: SignedInClient) => Promise<void>,
) => withApp({ ...options, localInspection: createLocalInspection() }, run);

const frame = z.record(z.string(), z.unknown());

type Inspection = DevInspection['inspection'];

const dev = (
  inspectors: readonly string[] = ['user-1'],
  parts: Partial<Inspection> = {},
): DevInspection => ({ inspection: stub<Inspection>(parts), inspectors });

test('API-3 the dev routes exist only with a development inspection', async () => {
  for (const story of [undefined, {}]) {
    await withLocalApp({ story }, async ({ get }) => {
      for (const path of DEV_PATHS) {
        assert.equal((await get(path)).status, 404);
      }
    });
  }
  await withApp({ story: { dev: dev() } }, async ({ get }) => {
    for (const path of DEV_PATHS) {
      assert.equal((await get(path)).status, 404);
    }
  });
});

test('API-26 capabilities follow the allowlist', async () => {
  for (const [inspectors, inspect] of [
    [['user-1'], true],
    [[], false],
  ] as const) {
    await withLocalApp({ story: { dev: dev(inspectors) } }, async ({ get }) => {
      const response = await get('dev/capabilities');
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { inspect });
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
    });
  }
});

test('SP-148 SP-149 the stream sends ready with the owner tag, changes and the preview in one stream', async () => {
  let left = new AbortController().signal;
  async function* changes() {
    await Promise.resolve();
    yield { type: 'ready', storyId: ID, developerId: 'user-1' } as const;
    yield { type: 'changed' } as const;
    // The change stream stays open: its end would end the whole stream (API-139).
    await new Promise<void>((resolve) => {
      left.addEventListener('abort', () => {
        resolve();
      });
    });
    return 'left' as const;
  }
  async function* batches() {
    await Promise.resolve();
    yield { step: 1, from: 1, to: 2, text: 'ab' };
  }
  const events: Inspection['events'] = (_developer, _story, signal) => {
    left = signal;
    return Promise.resolve(changes());
  };
  const preview = () => Promise.resolve(batches());
  await withLocalApp(
    { story: { dev: dev(['user-1'], { events, preview }) } },
    async ({ owner, raw }) => {
      const leave = new AbortController();
      const response = await raw(
        `dev/stories/${ID}/events?owner=${owner}&attempt=${ID}`,
        { signal: leave.signal },
      );
      assert.equal(response.status, 200);
      const decoder = new TextDecoder();
      let text = '';
      assert.ok(response.body);
      const reader: ReadableStreamDefaultReader<Uint8Array> =
        response.body.getReader();
      while (!text.includes('"preview"') || !text.includes('"changed"')) {
        const { done, value } = await reader.read();
        assert.ok(!done, text);
        text += decoder.decode(value, { stream: true });
      }
      leave.abort();
      const frames = text
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => frame.parse(JSON.parse(line.slice(6))));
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

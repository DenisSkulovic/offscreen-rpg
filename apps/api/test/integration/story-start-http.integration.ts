import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { test } from 'vitest';
import type { StoryPlay } from '@offscreen/story-play';
import { bodyOf } from '../fixtures/in-memory.js';
import { ID, withApp } from '../fixtures/library-app.js';
import { stub } from '../fixtures/stub.js';

type Start = StoryPlay['commands']['start'];

/** A Story Play that only takes starts. */
const starting = (
  start: Start = () =>
    Promise.resolve({ storyId: ID, stepId: null, replayed: false }),
) =>
  stub<StoryPlay>({
    commands: stub<StoryPlay['commands']>({ start }),
    reading: stub<StoryPlay['reading']>({
      readStart: () => Promise.resolve({ state: 'being_started', storyId: ID }),
    }),
  });

const PICTURE = `stories/${ID}/passages/1/illustration`;

/** A Story Play with a picture of passage 1 only. */
const illustrating = (seen: unknown[] = []) =>
  stub<StoryPlay>({
    illustrations: stub<StoryPlay['illustrations']>({
      request: (_actor, input) => {
        seen.push(input);
        return Promise.resolve({ illustrationId: ID, replayed: false });
      },
      readImage: (_actor, at, holds) => {
        if (!isDeepStrictEqual(at, { storyId: ID, passage: 1 })) {
          return Promise.resolve({ refused: 'not_found' });
        }
        const digest = 'a'.repeat(64);
        return Promise.resolve(
          holds?.(digest) === true
            ? { digest, unchanged: true }
            : {
                bytes: new Uint8Array([1, 2, 3]),
                contentType: 'image/png',
                digest,
              },
        );
      },
    }),
  });

test('API-31 API-32 an illustration is requested with the maximum that the view reported', async () => {
  const seen: unknown[] = [];
  await withApp(
    { story: { storyPlay: illustrating(seen) } },
    async ({ raw }) => {
      const asked = await raw(PICTURE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ maximum: '31457' }),
      });
      assert.equal(asked.status, 202);
      assert.deepEqual(await asked.json(), {
        illustrationId: ID,
        replayed: false,
      });
      assert.deepEqual(seen, [{ maximum: '31457', storyId: ID, passage: 1 }]);
    },
  );
});

test('API-79 API-111 to API-113 a picture is sent as its bytes, then confirmed with 304; a refusal is never kept', async () => {
  await withApp(
    { story: { storyPlay: illustrating() } },
    async ({ owner, raw }) => {
      const image = await raw(`${PICTURE}?owner=${owner}`);
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/png');
      assert.equal(image.headers.get('cache-control'), 'private, no-cache');
      const tag = `"${'a'.repeat(64)}"`;
      assert.equal(image.headers.get('etag'), tag);
      assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(
        [...new Uint8Array(await image.arrayBuffer())],
        [1, 2, 3],
      );

      const again = await raw(`${PICTURE}?owner=${owner}`, {
        // Without its own Cache-Control, fetch adds no-cache: a forced reload.
        headers: { 'if-none-match': `W/${tag}`, 'cache-control': 'max-age=0' },
      });
      assert.equal(again.status, 304);
      assert.equal(again.headers.get('etag'), tag);
      assert.equal(again.headers.get('cache-control'), 'private, no-cache');

      const missing = await raw(
        `stories/${ID}/passages/2/illustration?owner=${owner}`,
        { headers: { 'if-none-match': tag } },
      );
      assert.equal(missing.status, 404);
      assert.equal(missing.headers.get('cache-control'), 'no-store');
      assert.equal((await bodyOf(missing)).code, 'not_found');
    },
  );
});

test('API-16 API-79 the address of a picture opens nothing without the session cookie', async () => {
  await withApp(
    { story: { storyPlay: illustrating() } },
    async ({ owner, fetch, url }) => {
      const anonymous = await fetch(`${url}/api/${PICTURE}?owner=${owner}`);
      assert.equal(anonymous.status, 401);
    },
  );
});

/** The longest start the browser sends, in three-byte characters. */
const longestStart = () =>
  JSON.stringify({
    clientKey: 'longest',
    mode: 'live',
    maximum: '500',
    prompt: '\u20ac'.repeat(24_000),
    profile: { id: ID, revision: 1 },
    storytellerPrompt: '\u20ac'.repeat(2730),
  });
const post = (body: string, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body,
});

test('API-12 the story start takes the longest prompts whole, and refuses a body over its limit', async () => {
  const received: unknown[] = [];
  const taking = starting((_actor, body) => {
    received.push(body);
    return Promise.resolve({ storyId: ID, stepId: null, replayed: false });
  });
  await withApp({ story: { storyPlay: taking } }, async ({ raw }) => {
    const body = longestStart();
    assert.ok(Buffer.byteLength(body) > 64 * 1024);
    const accepted = await raw('stories', post(body));
    assert.equal(accepted.status, 202);
    assert.deepEqual(received, [JSON.parse(body)]);

    const over = await raw(
      'stories',
      post(JSON.stringify({ prompt: 'x'.repeat(256 * 1024) })),
    );
    assert.equal(over.status, 413);
    assert.equal((await bodyOf(over)).code, 'body_too_large');
    assert.equal(received.length, 1);
  });
});

test('API-12 every other route keeps the 64 KiB limit', async () => {
  await withApp({ story: { storyPlay: starting() } }, async ({ raw }) => {
    const response = await raw(
      `stories/${ID}/passages/1/illustration`,
      post(JSON.stringify({ maximum: 'x'.repeat(65 * 1024) })),
    );
    assert.equal(response.status, 413);
  });
});

test('API-13 a story start without a session cookie is refused before its body is read', async () => {
  await withApp(
    { story: { storyPlay: starting() } },
    async ({ owner, fetch, url }) => {
      // Over the limit: a body that were read would be refused as too large instead.
      const anonymous = await fetch(
        `${url}/api/stories`,
        post('x'.repeat(300 * 1024), {
          origin: 'http://localhost:3000',
          'x-offscreen-owner': owner,
        }),
      );
      assert.equal(anonymous.status, 401);
    },
  );
});

test('API-12 a JSON route refuses a body that is not application/json or is content-encoded', async () => {
  let started = 0;
  const counting = starting(() => {
    started += 1;
    return Promise.resolve({ storyId: ID, stepId: null, replayed: false });
  });
  await withApp({ story: { storyPlay: counting } }, async ({ raw }) => {
    for (const path of ['stories', `stories/${ID}/passages/1/illustration`]) {
      for (const [headers, body] of [
        [{ 'content-type': 'text/plain' }, '{}'],
        [{ 'content-type': 'application/x-www-form-urlencoded' }, '{}'],
        [{ 'content-encoding': 'gzip' }, gzipSync('{"clientKey":"k"}')],
      ] as const) {
        const response = await raw(path, { ...post('{}', headers), body });
        assert.equal(
          response.status,
          415,
          `${path} ${JSON.stringify(headers)}`,
        );
        assert.equal((await bodyOf(response)).code, 'unsupported_media_type');
      }
    }
    assert.equal(started, 0);
    // A request without a body names no media type and is not refused for it.
    const empty = await raw(`stories/${ID}/passages/1/illustration`, {
      method: 'POST',
    });
    assert.notEqual(empty.status, 415);
  });
});

/** A Story Play that records what reaches a command before the story begins. */
const settingUp = (received: unknown[]) => {
  const take =
    <T>(answer: T) =>
    (_actor: unknown, input: unknown) => {
      received.push(input);
      return Promise.resolve(answer);
    };
  const step = { stepId: ID, replayed: false };
  return stub<StoryPlay>({
    commands: stub<StoryPlay['commands']>({
      requestSetup: take(step),
      changePrompt: take({ revision: 2 }),
      keepSetup: take({ setup: 1 }),
      beginStory: take(step),
    }),
    reading: stub<StoryPlay['reading']>({
      readPrompts: () =>
        Promise.resolve({ current: { revision: 2, prompt: 'Begin.' } }),
    }),
  });
};

test('API-114 API-116 each route before the story begins is reached over HTTP and answers its status', async () => {
  const received: unknown[] = [];
  await withApp(
    { story: { storyPlay: settingUp(received) } },
    async ({ raw, get }) => {
      for (const [path, body, status, answer] of [
        [
          `steps/${ID}/setup`,
          { revision: 1, maximum: '5' },
          202,
          { stepId: ID, replayed: false },
        ],
        ['prompt', { revision: 1, prompt: 'x' }, 200, { revision: 2 }],
        ['setups/1/keep', { revision: 2 }, 200, { setup: 1 }],
        [
          'setups/1/first-passage',
          { revision: 1, maximum: '5' },
          202,
          { stepId: ID, replayed: false },
        ],
      ] as const) {
        const response = await raw(
          `stories/${ID}/${path}`,
          post(JSON.stringify(body)),
        );
        assert.equal(response.status, status, path);
        assert.deepEqual(await response.json(), answer, path);
      }
      assert.equal(received.length, 4);

      const prompts = await get(`stories/${ID}/prompts`);
      assert.equal(prompts.status, 200);
      assert.deepEqual(prompts.body, {
        current: { revision: 2, prompt: 'Begin.' },
      });
    },
  );
});

test('API-12 API-115 a changed Story Prompt as long as a start takes is accepted, a body over the limit refused', async () => {
  const received: unknown[] = [];
  await withApp(
    { story: { storyPlay: settingUp(received) } },
    async ({ raw }) => {
      // Fully escaped, the longest prompt is over the limit of every other route.
      const longest = `{"revision":1,"prompt":"${'\\u20ac'.repeat(24_000)}"}`;
      assert.ok(Buffer.byteLength(longest) > 64 * 1024);
      const path = `stories/${ID}/prompt`;
      const accepted = await raw(path, post(longest));
      assert.equal(accepted.status, 200);
      assert.equal(received.length, 1);

      const over = await raw(
        path,
        post(JSON.stringify({ prompt: 'x'.repeat(256 * 1024) })),
      );
      assert.equal(over.status, 413);
      assert.equal((await bodyOf(over)).code, 'body_too_large');
      assert.equal(received.length, 1);
    },
  );
});

test('API-13 API-115 a changed Story Prompt without a session cookie is refused before its body is read', async () => {
  await withApp(
    { story: { storyPlay: settingUp([]) } },
    async ({ owner, fetch, url }) => {
      const anonymous = await fetch(
        `${url}/api/stories/${ID}/prompt`,
        post('x'.repeat(300 * 1024), {
          origin: 'http://localhost:3000',
          'x-offscreen-owner': owner,
        }),
      );
      assert.equal(anonymous.status, 401);
    },
  );
});

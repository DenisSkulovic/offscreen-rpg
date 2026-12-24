import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { ID, withApp } from '../fixtures/library-app.mjs';

const calls = [];
const commands = {
  start: async (_actor, body) => {
    calls.push(['start', body.clientKey]);
    return { storyId: ID, stepId: null, replayed: false };
  },
};
const storyPlay = {
  commands,
  reading: {
    readStart: async (_actor, clientKey) => {
      calls.push(['readStart', clientKey]);
      return { state: 'being_started', storyId: ID };
    },
    readStartOffer: (mode) =>
      mode === 'live'
        ? { maximum: '500' }
        : mode === 'scripted'
          ? { refused: 'mode_unavailable' }
          : { refused: 'invalid_input' },
  },
};

test('SP-200 the start offer is served and refused by status', async () => {
  await withApp({ story: { storyPlay } }, async (get) => {
    const offer = await get('stories/start-offer?mode=live');
    assert.deepEqual([offer.status, offer.body], [200, { maximum: '500' }]);
    const unavailable = await get('stories/start-offer?mode=scripted');
    assert.deepEqual(
      [unavailable.status, unavailable.body.code],
      [422, 'mode_unavailable'],
    );
    const invalid = await get('stories/start-offer?mode=other');
    assert.deepEqual(
      [invalid.status, invalid.body.code],
      [400, 'invalid_request'],
    );
  });
});

test('API-32 a start answers the start state under its client key', async () => {
  await withApp({ story: { storyPlay } }, async (get, _owner, raw) => {
    const response = await raw('stories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clientKey: 'k1',
        mode: 'live',
        maximum: '5',
        prompt: 'Begin.',
      }),
    });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), {
      state: 'being_started',
      storyId: ID,
    });
    assert.deepEqual(calls, [
      ['start', 'k1'],
      ['readStart', 'k1'],
    ]);
    const read = await get('stories/starts/k1');
    assert.deepEqual(read.body, { state: 'being_started', storyId: ID });
  });
});

test('API-15 API-78 API-79 an illustration is requested with its maximum and read as bytes, by a session only', async () => {
  const seen = [];
  const illustrating = {
    illustrations: {
      request: async (_actor, input) => {
        seen.push(input);
        return { illustrationId: ID, replayed: false };
      },
      readImage: async (_actor, at) =>
        at.passage === 2
          ? { refused: 'not_found' }
          : { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' },
    },
  };
  await withApp(
    { story: { storyPlay: illustrating } },
    async (_get, owner, raw, { fetch, url }) => {
      const asked = await raw(`stories/${ID}/passages/1/illustration`, {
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

      const image = await raw(
        `stories/${ID}/passages/1/illustration?owner=${owner}`,
      );
      assert.equal(image.status, 200);
      assert.equal(image.headers.get('content-type'), 'image/png');
      assert.equal(image.headers.get('cache-control'), 'private, no-store');
      assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(
        [...new Uint8Array(await image.arrayBuffer())],
        [1, 2, 3],
      );

      // The address carries the owner tag, so only the session cookie is missing.
      const anonymous = await fetch(
        `${url}/api/stories/${ID}/passages/1/illustration?owner=${owner}`,
      );
      assert.equal(anonymous.status, 401);

      const missing = await raw(
        `stories/${ID}/passages/2/illustration?owner=${owner}`,
      );
      assert.equal(missing.status, 404);
      assert.equal((await missing.json()).code, 'not_found');
    },
  );
});

test('API-10 the retired prepared-experience and creative-option routes do not exist', async () => {
  await withApp({ story: { storyPlay } }, async (get) => {
    for (const path of ['starter/experiences', 'creative-settings/options']) {
      const response = await get(path);
      assert.deepEqual(
        [response.status, response.body.code],
        [404, 'not_available'],
        path,
      );
    }
  });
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
const post = (body, headers = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body,
});

test('API-12 the story start takes the longest prompts whole, and refuses a body over its limit', async () => {
  const received = [];
  const taking = {
    ...storyPlay,
    commands: {
      start: async (_actor, body) => {
        received.push(body);
        return { storyId: ID, stepId: null, replayed: false };
      },
    },
  };
  await withApp({ story: { storyPlay: taking } }, async (_get, _owner, raw) => {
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
    assert.equal((await over.json()).code, 'body_too_large');
    assert.equal(received.length, 1);
  });
});

test('API-12 every other route keeps the 64 KiB limit', async () => {
  await withApp({ story: { storyPlay } }, async (_get, _owner, raw) => {
    const response = await raw(
      `stories/${ID}/passages/1/illustration`,
      post(JSON.stringify({ maximum: 'x'.repeat(65 * 1024) })),
    );
    assert.equal(response.status, 413);
  });
});

test('API-13 a story start without a session cookie is refused before its body is read', async () => {
  await withApp(
    { story: { storyPlay } },
    async (_get, owner, _raw, { fetch, url }) => {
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
  const counting = {
    ...storyPlay,
    commands: {
      start: async () => {
        started += 1;
        return { storyId: ID, stepId: null, replayed: false };
      },
    },
  };
  await withApp({ story: { storyPlay: counting } }, async (_get, _o, raw) => {
    for (const path of ['stories', `stories/${ID}/passages/1/illustration`]) {
      for (const headers of [
        { 'content-type': 'text/plain' },
        { 'content-type': 'application/x-www-form-urlencoded' },
        { 'content-encoding': 'gzip' },
      ]) {
        const response = await raw(path, {
          ...post('{}', headers),
          ...(headers['content-encoding'] && {
            body: gzipSync('{"clientKey":"k"}'),
          }),
        });
        assert.equal(
          response.status,
          415,
          `${path} ${JSON.stringify(headers)}`,
        );
        assert.equal((await response.json()).code, 'unsupported_media_type');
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

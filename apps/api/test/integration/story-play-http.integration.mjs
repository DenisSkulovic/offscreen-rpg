// The API's HTTP surface of Story Play over a disposable PostgreSQL 18, scripted mode: the real
// Nest app on the real Story Play package. Provider-free. Needs DB_TEST_ADMIN_URL (a disposable
// superuser URL) and the Story Play specification harness built:
//   pnpm --filter @offscreen/story-play exec tsc -p tsconfig.test.json
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { createAuthnServices, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { ProcessRedisClient } from '../../dist/src/host/redis.client.js';

const { fetch, AbortController, TextDecoder } = globalThis;
const ORIGIN = 'http://localhost:3000';
const HARNESS = pathToFileURL(
  fileURLToPath(
    new URL(
      '../../../../packages/domain/story-play/build/test/fixtures/harness.js',
      import.meta.url,
    ),
  ),
).href;

let harness, kit, app, url, auth, database, authn;

before(async () => {
  if (process.env.DB_TEST_ADMIN_URL === undefined) {
    return;
  }
  kit = await import(HARNESS);
  harness = await kit.provision();
  database = {
    db: harness.db,
    close: async () => {
      void 0;
    },
    checkConnection: async () => {
      void 0;
    },
  };
  authn = createAuthnServices(harness.db, {
    origin: ORIGIN,
    secret: 'story-play-http-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth = authn.auth;
  // Fixture sessions: the cookie names the user and the session.
  auth.api.getSession = async ({ headers }) => {
    const cookie = headers.get?.('cookie') ?? headers.cookie;
    const [, id, session] =
      /session_token=([^|;]+)\|([^;]+)/.exec(cookie) ?? [];
    return id
      ? {
          user: { id, name: 'Ada', email: 'ada@example.com' },
          session: { id: session },
        }
      : null;
  };
  app = await createApp(database, authn, ORIGIN, {
    story: { storyPlay: harness.services },
  });
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});

after(async () => {
  await app?.close();
  await harness?.cleanup();
});

/** A signed-in browser of one fixture player. */
function browser(player, session = 's1') {
  const id = player.userId;
  const owner = deriveOwnerTag(auth.ownerTagKey, id, session);
  const headers = {
    cookie: `x.session_token=${id}|${session}`,
    origin: ORIGIN,
    'x-offscreen-owner': owner,
  };
  const call = async (method, path, body, extra = {}) => {
    const merged = Object.fromEntries(
      Object.entries({
        ...headers,
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...extra,
      }).filter(([, value]) => value !== undefined),
    );
    const response = await fetch(`${url}/api/${path}`, {
      method,
      headers: merged,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (method === 'GET') {
      assert.equal(response.headers.get('cache-control'), 'no-store', path);
    }
    return { status: response.status, body: await response.json() };
  };
  /** Opens the story's event stream; the caller aborts it. */
  const stream = (storyId, abort, ownerTag = owner) =>
    fetch(`${url}/api/stories/${storyId}/events?owner=${ownerTag}`, {
      headers: { cookie: headers.cookie },
      signal: abort.signal,
    });
  return { call, owner, headers, stream, actor: player };
}

const problem = (response, status, code) => {
  assert.deepEqual(
    [response.status, response.body.code],
    [status, code],
    JSON.stringify(response.body),
  );
  return response.body;
};
const withoutRequestId = ({ requestId: _ignored, ...rest }) => rest;

const startBody = (prompt = 'A bell under the tide.') => ({
  clientKey: randomUUID(),
  mode: 'scripted',
  maximum: harness.policy.opening.scripted.cap,
  prompt,
});

/** Reads one chunk, or `null` when nothing arrives in time. */
async function chunk(reader, ms = 1500) {
  const read = reader.read();
  const none = Symbol('none');
  const first = await Promise.race([read, sleep(ms).then(() => none)]);
  return first === none ? null : first;
}

/** True when the stream ends within the time while the reader drains what was queued. */
async function ends(reader, ms = 5000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const next = await chunk(reader, deadline - Date.now());
    if (next?.done === true) {
      return true;
    }
  }
  return false;
}

const storyRows = async () =>
  (await harness.rows('select count(*)::int as n from story'))[0].n;

describe(
  'Story Play over HTTP',
  { skip: !process.env.DB_TEST_ADMIN_URL },
  () => {
    it('API-31 API-32 an owner-tag refusal admits nothing', async () => {
      const ada = browser(await harness.participant());
      const before = [await storyRows(), harness.started.length];
      const body = startBody();
      problem(
        await ada.call('POST', 'stories', body, {
          'x-offscreen-owner': undefined,
        }),
        428,
        'web_owner_required',
      );
      problem(
        await ada.call('POST', 'stories', body, {
          'x-offscreen-owner': 'not-a-tag',
        }),
        400,
        'web_owner_malformed',
      );
      const other = browser(await harness.participant());
      problem(
        await ada.call('POST', 'stories', body, {
          'x-offscreen-owner': other.owner,
        }),
        409,
        'web_owner_changed',
      );
      assert.deepEqual([await storyRows(), harness.started.length], before);
    });

    it('API-32 a start and its lost-response replay answer alike; a changed body conflicts', async () => {
      const ada = browser(await harness.participant());
      const body = startBody();
      const first = await ada.call('POST', 'stories', body);
      assert.equal(first.status, 202, JSON.stringify(first.body));
      const attempts = harness.started.length;
      const stories = await storyRows();
      const replay = await ada.call('POST', 'stories', body);
      assert.equal(replay.status, 202);
      assert.deepEqual(replay.body, first.body);
      assert.deepEqual(
        [await storyRows(), harness.started.length],
        [stories, attempts],
      );
      const read = await ada.call('GET', `stories/starts/${body.clientKey}`);
      assert.equal(read.status, 200);
      assert.equal(read.body.storyId, first.body.storyId);
      problem(
        await ada.call('POST', 'stories', {
          ...body,
          prompt: 'A different premise.',
        }),
        409,
        'start_conflict',
      );
      assert.equal(await storyRows(), stories);
    });

    it('API-32 a choice and its replay answer alike; another option conflicts', async () => {
      const ada = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      const maximum = await harness.maximumFor(ada.actor, storyId);
      const path = `stories/${storyId}/passages/1/choice`;
      const first = await ada.call('POST', path, { option: 0, maximum });
      assert.equal(first.status, 202, JSON.stringify(first.body));
      const attempts = harness.started.length;
      const replay = await ada.call('POST', path, { option: 0, maximum });
      assert.equal(replay.status, 202);
      assert.equal(replay.body.stepId, first.body.stepId);
      assert.equal(harness.started.length, attempts);
      problem(
        await ada.call('POST', path, { option: 1, maximum }),
        409,
        'already_chosen',
      );
    });

    it('API-29 a story is still read while Redis is unreachable', async () => {
      const ada = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      // Nothing listens on port 1.
      const redis = new ProcessRedisClient().open('redis://127.0.0.1:1', {
        warn: () => undefined,
      });
      const alone = await createApp(database, authn, ORIGIN, {
        story: { storyPlay: harness.services },
        redis,
      });
      try {
        await alone.listen(0, '127.0.0.1');
        const response = await fetch(
          `${await alone.getUrl()}/api/stories/${storyId}`,
          { headers: ada.headers },
        );
        assert.equal(response.status, 200);
        assert.equal((await response.json()).passage.number, 1);
      } finally {
        await alone.close();
      }
    });

    it('API-31 API-33 reads are the member only; a stranger sees what a missing story shows', async () => {
      const ada = browser(await harness.participant());
      const eve = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      for (const path of [
        '',
        '/passages',
        '/passages/1',
        '/passages/1/library',
      ]) {
        const mine = await ada.call('GET', `stories/${storyId}${path}`);
        assert.equal(mine.status, 200, `${path} ${JSON.stringify(mine.body)}`);
        const foreign = await eve.call('GET', `stories/${storyId}${path}`);
        const missing = await eve.call('GET', `stories/${randomUUID()}${path}`);
        problem(foreign, 404, 'not_found');
        assert.deepEqual(
          withoutRequestId(foreign.body),
          withoutRequestId(missing.body),
          path,
        );
      }
      const list = await eve.call('GET', 'stories');
      assert.equal(list.status, 200);
      assert.deepEqual(list.body.items, []);
      const abort = new AbortController();
      try {
        const response = await eve.stream(storyId, abort);
        assert.equal(response.status, 404);
      } finally {
        abort.abort();
      }
      const chosen = await eve.call(
        'POST',
        `stories/${storyId}/passages/1/choice`,
        {
          option: 0,
          maximum: await harness.maximumFor(ada.actor, storyId),
        },
      );
      problem(chosen, 404, 'not_found');
    });

    it('API-31 a view concurrent with a membership write still answers', async () => {
      const ada = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      const guests = [];
      for (let i = 0; i < 3; i += 1) {
        guests.push(await harness.participant());
      }
      const reads = Array.from({ length: 20 }, () =>
        ada.call('GET', `stories/${storyId}`),
      );
      const writes = guests.map((guest) =>
        harness.addMember(storyId, ada.actor, ['read']).then(() => guest),
      );
      const answered = await Promise.race([
        Promise.all([...reads, ...writes]),
        sleep(15000).then(() => null),
      ]);
      assert.notEqual(answered, null, 'a read or a membership write hung');
      for (const response of answered.slice(0, reads.length)) {
        assert.equal(response.status, 200, JSON.stringify(response.body));
      }
    });

    it('API-34 the event stream opens with the owner query and holds two per user and story', async () => {
      const ada = browser(await harness.participant());
      const other = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      problem(
        await ada.call('GET', `stories/${storyId}/events?owner=${other.owner}`),
        409,
        'web_owner_changed',
      );
      const abort = new AbortController();
      try {
        const open = [
          await ada.stream(storyId, abort),
          await ada.stream(storyId, abort),
        ];
        for (const response of open) {
          assert.equal(response.status, 200);
          assert.match(
            response.headers.get('content-type'),
            /text\/event-stream/,
          );
        }
        // The connection is the readiness signal; a notice is one message naming the story.
        const reader = open[0].body.getReader();
        const maximum = await harness.maximumFor(ada.actor, storyId);
        const chosen = await ada.call(
          'POST',
          `stories/${storyId}/passages/1/choice`,
          {
            option: 0,
            maximum,
          },
        );
        assert.equal(chosen.status, 202, JSON.stringify(chosen.body));
        // A transport flush (a bare newline) is not an event: read on to the first frame.
        let text = '';
        for (let reads = 0; reads < 5 && !/data:/.test(text); reads += 1) {
          const frame = await chunk(reader);
          assert.ok(frame && !frame.done, 'no notice after the choice');
          text += new TextDecoder().decode(frame.value);
        }
        assert.match(text, /event: message|data:/);
        assert.ok(!/ready/.test(text), text);
        assert.ok(text.includes(storyId));
        const third = await ada.stream(storyId, abort);
        problem(
          { status: third.status, body: await third.json() },
          429,
          'rate_limited',
        );
      } finally {
        abort.abort();
      }
    });

    it('API-31 API-34 a revoked member loses the story, its reads and its stream', async () => {
      const ada = browser(await harness.participant());
      const { storyId } = await harness.startedStory(ada.actor, 1);
      const eve = browser(
        await harness.addMember(storyId, ada.actor, ['read']),
        's2',
      );
      for (const path of ['', '/passages', '/passages/1/library']) {
        assert.equal(
          (await eve.call('GET', `stories/${storyId}${path}`)).status,
          200,
          path,
        );
      }
      const abort = new AbortController();
      try {
        const response = await eve.stream(storyId, abort);
        assert.equal(response.status, 200);
        const reader = response.body.getReader();
        await harness.removeMember(storyId, ada.actor, eve.actor);
        for (const path of [
          '',
          '/passages',
          '/passages/1',
          '/passages/1/library',
        ]) {
          problem(
            await eve.call('GET', `stories/${storyId}${path}`),
            404,
            'not_found',
          );
        }
        const reopened = await eve.stream(storyId, abort);
        assert.equal(reopened.status, 404);
        // The next notice reaches the open stream, which finds the right gone and ends.
        const maximum = await harness.maximumFor(ada.actor, storyId);
        await ada.call('POST', `stories/${storyId}/passages/1/choice`, {
          option: 0,
          maximum,
        });
        assert.equal(
          await ends(reader),
          true,
          'the revoked stream stayed open',
        );
      } finally {
        abort.abort();
      }
    });
  },
);

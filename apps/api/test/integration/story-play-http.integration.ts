// The API's HTTP surface of Story Play over a disposable PostgreSQL 18, scripted mode: the real
// Nest app on the real Story Play package. Provider-free.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { AuthnServices } from '@offscreen/authn';
import type { Database } from '@offscreen/db';
import { createApp } from '../../src/app.js';
import { ProcessRedisClient } from '../../src/host/redis.client.js';
import {
  authnOver,
  database,
  ORIGIN,
  ownerTag,
  type Found,
  type Lookup,
} from '../fixtures/api-app.js';
import { bodyOf } from '../fixtures/in-memory.js';
import { capturedLog } from '../fixtures/observation-log.js';
import {
  provisionStoryPlay,
  type Player,
  type StoryPlayHarness,
} from '../fixtures/story-play-harness.js';

let harness: StoryPlayHarness;
let over: Database;
let authn: AuthnServices;
let url: string;
/** What was opened, closed last first; a failed start closes what it had opened. */
const opened: (() => Promise<void>)[] = [];

const found = (id: string, session: string): Found => ({
  user: { id, name: 'Ada', email: 'ada@example.com' },
  session: { id: session },
});

/** Fixture sessions: the cookie names the user and the session. */
const lookup: Lookup = (headers) => {
  const [, id, session] =
    /session_token=([^|;]+)\|([^;]+)/.exec(headers.get('cookie') ?? '') ?? [];
  return Promise.resolve(id && session ? found(id, session) : null);
};

beforeAll(async () => {
  harness = await provisionStoryPlay();
  opened.push(() => harness.cleanup());
  over = database({
    db: harness.db,
    checkConnection: () => Promise.resolve(),
  });
  authn = authnOver(harness.db, lookup);
  const app = await createApp(over, authn, ORIGIN, {
    story: { storyPlay: harness.services },
  });
  opened.push(() => app.close());
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
}, 60_000);

afterAll(async () => {
  for (const close of opened.reverse()) {
    await close();
  }
});

type Answer = Readonly<{ status: number; body: Record<string, unknown> }>;
type Reader = ReadableStreamDefaultReader<Uint8Array>;

const readerOf = (response: Response): Reader => {
  assert.ok(response.body);
  return response.body.getReader();
};

/** A signed-in browser of one fixture player. */
function browser(player: Player, session = 's1') {
  const id = player.userId;
  const owner = ownerTag(authn, found(id, session));
  const headers = {
    cookie: `x.session_token=${id}|${session}`,
    origin: ORIGIN,
    'x-offscreen-owner': owner,
  };
  const call = async (
    method: string,
    path: string,
    body?: object,
    /** An owner tag other than the player's own; null sends none. */
    tag: string | null = owner,
  ): Promise<Answer> => {
    const { cookie, origin } = headers;
    const response = await fetch(`${url}/api/${path}`, {
      method,
      headers: {
        cookie,
        origin,
        ...(tag !== null && { 'x-offscreen-owner': tag }),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : null,
    });
    if (method === 'GET') {
      assert.equal(response.headers.get('cache-control'), 'no-store', path);
    }
    return { status: response.status, body: await bodyOf(response) };
  };
  /** Opens the story's event stream; the caller aborts it. */
  const stream = (storyId: string, abort: AbortController) =>
    fetch(`${url}/api/stories/${storyId}/events?owner=${owner}`, {
      headers: { cookie: headers.cookie },
      signal: abort.signal,
    });
  return { call, owner, headers, stream, actor: player };
}

const problem = (response: Answer, status: number, code: string) => {
  assert.deepEqual(
    [response.status, response.body.code],
    [status, code],
    JSON.stringify(response.body),
  );
};
const withoutRequestId = (body: Answer['body']) => ({
  ...body,
  requestId: undefined,
});

const startBody = (prompt = 'A bell under the tide.') => ({
  clientKey: randomUUID(),
  mode: 'scripted',
  maximum: harness.policy.opening.scripted.cap,
  prompt,
});

/** Reads one chunk, or `null` when nothing arrives in time. */
async function chunk(reader: Reader, ms = 1500) {
  return Promise.race([reader.read(), sleep(ms).then(() => null)]);
}

/** True when the stream ends within the time while the reader drains what was queued. */
async function ends(reader: Reader, ms = 5000) {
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
  (await harness.rows('select count(*)::int as n from story'))[0]?.n;

describe('Story Play over HTTP', () => {
  it('API-31 API-32 an owner-tag refusal admits nothing', async () => {
    const ada = browser(await harness.participant());
    const before = [await storyRows(), harness.started.length];
    const body = startBody();
    problem(
      await ada.call('POST', 'stories', body, null),
      428,
      'web_owner_required',
    );
    problem(
      await ada.call('POST', 'stories', body, 'not-a-tag'),
      400,
      'web_owner_malformed',
    );
    const other = browser(await harness.participant());
    problem(
      await ada.call('POST', 'stories', body, other.owner),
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
    const redis = new ProcessRedisClient().open(
      'redis://127.0.0.1:1',
      capturedLog().logger,
    );
    const alone = await createApp(over, authn, ORIGIN, {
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
      assert.partialDeepStrictEqual(await response.json(), {
        passage: { number: 1 },
      });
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
    const reads = Array.from({ length: 20 }, () =>
      ada.call('GET', `stories/${storyId}`),
    );
    const writes = Array.from({ length: 3 }, () =>
      harness.addMember(storyId, ada.actor, ['read']),
    );
    const answered = await Promise.race([
      Promise.all([Promise.all(reads), Promise.all(writes)]),
      sleep(8000).then(() => null),
    ]);
    assert.ok(answered, 'a read or a membership write hung');
    for (const response of answered[0]) {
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
      const first = await ada.stream(storyId, abort);
      const second = await ada.stream(storyId, abort);
      for (const response of [first, second]) {
        assert.equal(response.status, 200);
        assert.match(
          response.headers.get('content-type') ?? '',
          /text\/event-stream/,
        );
      }
      // The connection is the readiness signal; a notice is one message naming the story.
      const reader = readerOf(first);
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
      for (let reads = 0; reads < 5 && !text.includes('data:'); reads += 1) {
        const frame = await chunk(reader);
        assert.ok(frame && !frame.done, 'no notice after the choice');
        text += new TextDecoder().decode(frame.value);
      }
      assert.match(text, /event: message|data:/);
      assert.ok(!text.includes('ready'), text);
      assert.ok(text.includes(storyId));
      const third = await ada.stream(storyId, abort);
      problem(
        { status: third.status, body: await bodyOf(third) },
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
      const reader = readerOf(response);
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
      assert.equal(await ends(reader), true, 'the revoked stream stayed open');
    } finally {
      abort.abort();
    }
  });
});

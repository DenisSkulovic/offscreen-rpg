// The API's HTTP surface of Story Play over a disposable PostgreSQL 18, scripted mode: the real
// Nest app on the real Story Play package. Provider-free.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, it, onTestFinished } from 'vitest';
import type { AuthnServices } from '@offscreen/authn';
import type { Database } from '@offscreen/db';
import {
  libraryHistorySchema,
  libraryPageSchema,
} from '@offscreen/story-play/schemas';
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
  /** Opens the story's event stream, left when its case ends. */
  const stream = (storyId: string) => {
    const leaving = new AbortController();
    onTestFinished(() => {
      leaving.abort();
    });
    return fetch(`${url}/api/stories/${storyId}/events?owner=${owner}`, {
      headers: { cookie: headers.cookie },
      signal: leaving.signal,
    });
  };
  return { call, owner, headers, stream, actor: player };
}

/** Takes the first option of passage 1. */
async function choose(as: ReturnType<typeof browser>, storyId: string) {
  const maximum = await harness.maximumFor(as.actor, storyId);
  const path = `stories/${storyId}/passages/1/choice`;
  const chosen = await as.call('POST', path, { option: 0, maximum });
  assert.equal(chosen.status, 202, JSON.stringify(chosen.body));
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
  it('API-118 the documents of a setup are read at passage 0, and no passage is', async () => {
    const player = await harness.participant();
    const { storyId } = await harness.setUpStory(player, {
      'keeper.md': 'Ada.',
    });
    const ada = browser(player);
    const library = `stories/${storyId}/passages/0/library`;

    const list = await ada.call('GET', library);
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const [document, ...others] = libraryPageSchema.parse(list.body).items;
    assert.deepEqual([document?.path, others], ['keeper.md', []]);

    const at = `${library}/${String(document?.documentId)}`;
    const read = await ada.call('GET', at);
    assert.deepEqual([read.status, read.body.text], [200, 'Ada.']);
    // A history is a list, which `call` does not read.
    const history = await fetch(`${url}/api/${at}/history`, {
      headers: ada.headers,
    });
    assert.equal(history.status, 200);
    assert.equal(libraryHistorySchema.parse(await history.json()).length, 1);
    problem(
      await ada.call('GET', `stories/${storyId}/passages/0`),
      400,
      'invalid_request',
    );
  });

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

  it('API-32 a start repeated after a lost response answers alike and starts nothing again', async () => {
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

  it("API-31 API-33 a stranger reads another person's story as they read a missing one", async () => {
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
  });

  it("API-31 a stranger neither watches nor continues another person's story", async () => {
    const ada = browser(await harness.participant());
    const eve = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    assert.equal((await eve.stream(storyId)).status, 404);
    const attempts = harness.started.length;
    const chosen = await eve.call(
      'POST',
      `stories/${storyId}/passages/1/choice`,
      {
        option: 0,
        maximum: await harness.maximumFor(ada.actor, storyId),
      },
    );
    problem(chosen, 404, 'not_found');
    assert.equal(harness.started.length, attempts);
  });

  it('API-31 a view does not wait for a membership write in progress, and is refused once it is committed', async () => {
    const ada = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    const eve = browser(await harness.addMember(storyId, ada.actor, ['read']));
    const removal = await harness.db.$client.connect();
    try {
      await removal.query('begin');
      await removal.query('select 1 from story where id = $1 for update', [
        storyId,
      ]);
      await removal.query(
        'delete from story_member where story_id = $1 and user_id = $2',
        [storyId, eve.actor.userId],
      );
      const during = await eve.call('GET', `stories/${storyId}`);
      assert.equal(during.status, 200, JSON.stringify(during.body));
      await removal.query('commit');
    } finally {
      removal.release();
    }
    problem(await eve.call('GET', `stories/${storyId}`), 404, 'not_found');
  });

  it('API-38 a choice reaches the open event stream as a notice that names the story', async () => {
    const ada = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    const response = await ada.stream(storyId);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get('content-type') ?? '',
      /text\/event-stream/,
    );
    const reader = readerOf(response);
    await choose(ada, storyId);
    // A transport flush (a bare newline) is not an event: read on to the first frame.
    let text = '';
    for (let reads = 0; reads < 5 && !text.includes('data:'); reads += 1) {
      const frame = await chunk(reader);
      assert.ok(frame && !frame.done, 'no notice after the choice');
      text += new TextDecoder().decode(frame.value);
    }
    assert.match(text, /data:/);
    assert.ok(!text.includes('ready'), text);
    assert.ok(text.includes(storyId));
  });

  it("API-24 an event stream asked for with another session's tag is refused", async () => {
    const ada = browser(await harness.participant());
    const other = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    problem(
      await ada.call('GET', `stories/${storyId}/events?owner=${other.owner}`),
      409,
      'web_owner_changed',
    );
  });

  it('SP-198 a third event stream of one user and story is refused', async () => {
    const ada = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    assert.equal((await ada.stream(storyId)).status, 200);
    assert.equal((await ada.stream(storyId)).status, 200);
    const third = await ada.stream(storyId);
    problem(
      { status: third.status, body: await bodyOf(third) },
      429,
      'rate_limited',
    );
  });

  it('API-25 API-31 the open stream of a removed member ends at the next notice, and does not open again', async () => {
    const ada = browser(await harness.participant());
    const { storyId } = await harness.startedStory(ada.actor, 1);
    const eve = browser(await harness.addMember(storyId, ada.actor, ['read']));
    const response = await eve.stream(storyId);
    assert.equal(response.status, 200);
    await harness.removeMember(storyId, ada.actor, eve.actor);
    await choose(ada, storyId);
    assert.equal(
      await ends(readerOf(response)),
      true,
      'the removed member still watches',
    );
    assert.equal((await eve.stream(storyId)).status, 404);
  });
});

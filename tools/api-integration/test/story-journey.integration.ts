// The story journey over HTTP in scripted mode: start, passage 1, choose, passage 2.
// Runs against a running stack (API, Worker, PostgreSQL, Temporal, Redis) that serves a scripted
// route. Needs API_ORIGIN, API_COOKIE (a signed-in session cookie), API_OWNER_TAG (that
// session's owner tag) and STARTER_PIN (a prepared starter's pin). Provider-free by construction.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { env } from 'node:process';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = env.API_ORIGIN ?? '';
const headers = {
  cookie: env.API_COOKIE ?? '',
  origin,
  'x-offscreen-owner': env.API_OWNER_TAG ?? '',
  'content-type': 'application/json',
};
const MAXIMUM = env.STORY_MAXIMUM ?? '1000000';

interface Body {
  readonly storyId?: string;
  readonly options?: unknown;
}

function bodyOf(value: unknown): Body {
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  return {
    ...('storyId' in value &&
      typeof value.storyId === 'string' && { storyId: value.storyId }),
    ...('options' in value && { options: value.options }),
  };
}

async function call(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Body }> {
  const response = await fetch(`${origin}/api${path}`, {
    method,
    headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text === '' ? {} : bodyOf(JSON.parse(text)),
  };
}

/** The passage once the Worker has published it (the attempt is asynchronous). */
async function passage(storyId: string, number: number) {
  for (let waited = 0; waited < 60_000; waited += 500) {
    const read = await call(
      'GET',
      `/stories/${storyId}/passages/${String(number)}`,
    );
    if (read.status === 200) {
      return read.body;
    }
    assert.equal(read.status, 404, JSON.stringify(read.body));
    await sleep(500);
  }
  return assert.fail(`passage ${String(number)} was not published`);
}

test('a story starts, publishes passage 1, takes a choice and publishes passage 2', async () => {
  const clientKey = randomUUID();
  const started = await call('POST', '/stories', {
    clientKey,
    mode: 'scripted',
    maximum: MAXIMUM,
    source: { kind: 'prepared', pin: env.STARTER_PIN ?? '' },
  });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const { storyId } = started.body;
  assert.ok(storyId, 'the start names its story');

  // The same start again is the same story (API-32).
  const replay = await call('POST', '/stories', {
    clientKey,
    mode: 'scripted',
    maximum: MAXIMUM,
    source: { kind: 'prepared', pin: env.STARTER_PIN ?? '' },
  });
  assert.equal(replay.status, 202);
  assert.equal(replay.body.storyId, storyId);

  const first = await passage(storyId, 1);
  assert.ok(Array.isArray(first.options), 'passage 1 offers options');

  const chosen = await call('POST', `/stories/${storyId}/passages/1/choice`, {
    option: 0,
    maximum: MAXIMUM,
  });
  assert.equal(chosen.status, 202, JSON.stringify(chosen.body));

  await passage(storyId, 2);
  const list = await call('GET', `/stories/${storyId}/passages`);
  assert.equal(list.status, 200);
});

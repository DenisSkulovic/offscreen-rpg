import 'reflect-metadata';
import assert from 'node:assert/strict';
import { expect, test, vi } from 'vitest';
import type { MessageEvent } from '@nestjs/common';
import { LiveListeners } from '@offscreen/cache';
import {
  SubscriptionLimitReached,
  type StoryPlay,
} from '@offscreen/story-play';
import { SseStream } from '@nestjs/core/router/sse-stream.js';
import type { Response } from 'express';
import { declared } from '../../../test/fixtures/controller-route.js';
import {
  USER,
  sessionCheck,
} from '../../../test/fixtures/controller-session.js';
import {
  ended,
  open,
  recordStreams,
} from '../../../test/fixtures/stream-figures.js';
import { mockTimeouts } from '../../../test/fixtures/mocked-time.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { EventStreamDrain } from './event-stream-drain.state.js';
import { StoryEventsController } from './story-events.controller.js';
import { StreamFiguresClient } from './stream-figures.client.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const turn = () => new Promise((resolve) => setImmediate(resolve));

type Subscribe = StoryPlay['progress']['subscribe'];

async function* notices() {
  await Promise.resolve();
  // A notice with more than the story: only the story is sent.
  const first = { storyId: STORY, version: 7, secret: 'content' };
  yield first;
  yield { storyId: STORY };
  return 'left' as const;
}

function events(
  subscribe: (
    signal: AbortSignal,
    stillHeard: () => Promise<boolean>,
  ) => ReturnType<Subscribe> = () => Promise.resolve(notices()),
  { playing = true, responding = true } = {},
) {
  const calls: unknown[][] = [];
  const { checks, session } = sessionCheck();
  const controller = new StoryEventsController(
    playing
      ? stub<StoryPlay>({
          progress: stub<StoryPlay['progress']>({
            subscribe: (actor, storyId, signal, stillHeard) => {
              calls.push([actor, storyId]);
              return subscribe(signal, stillHeard);
            },
          }),
        })
      : undefined,
    checks,
    new EventStreamDrain(),
    new StreamFiguresClient(),
  );
  const request = stub<AuthenticatedRequest>({
    user: USER,
    headers: {},
    res: responding ? stub<Response>({ writableNeedDrain: false }) : undefined,
  });
  const leave = new AbortController();
  const opened = () => controller.events(request, STORY, leave.signal);
  return { opened, calls, leave, session };
}

async function read(stream: ReturnType<ReturnType<typeof events>['opened']>) {
  const sent: MessageEvent['data'][] = [];
  const ended = { complete: false };
  (await stream).subscribe({
    // The wait the browser is told first carries no data (API-144).
    next: ({ data }) => data !== undefined && sent.push(data),
    complete: () => (ended.complete = true),
  });
  await turn();
  return { sent, ended };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test("API-20 API-38 a player stream subscribes as the session's user and names only the story", async () => {
  const { opened, calls } = events();
  const { sent, ended } = await read(opened());
  assert.deepEqual(calls, [[{ userId: 'user-1' }, STORY]]);
  assert.deepEqual(sent, [{ storyId: STORY }, { storyId: STORY }]);
  assert.equal(ended.complete, true);
});

/** What Nest writes to the connection for these messages. */
function written(messages: readonly MessageEvent[]): string {
  const stream = new SseStream();
  for (const message of messages) {
    stream.writeMessage(message, () => undefined);
  }
  return String(stream.read());
}

test('API-145 at a sign of life a player stream writes an event named alive, with an empty data line', async () => {
  async function* signs() {
    await Promise.resolve();
    yield 'alive' as const;
    return 'left' as const;
  }
  const { opened } = events(() => Promise.resolve(signs()));
  const sent: MessageEvent[] = [];
  (await opened()).subscribe((message) => {
    // The wait the browser is told first is not a sign of life (API-144).
    if (message.retry === undefined) {
      sent.push(message);
    }
  });
  await turn();

  assert.match(written(sent), /^event: alive\nid: 1\ndata: \n\n$/u);
});

/** Subscribing as Story Play does: a listener whose permission is the host's condition. */
function listening() {
  const listeners = new LiveListeners<{ storyId: string }>();
  const subscribe = (signal: AbortSignal, stillHeard: () => Promise<boolean>) =>
    Promise.resolve(
      listeners.open({
        topic: STORY,
        holder: 'user-1',
        notice: { storyId: STORY },
        signal,
        tickMs: 15_000,
        pauseMs: 1_000,
        permit: stillHeard,
      }),
    );
  return { listeners, subscribe };
}

test.each([
  { session: 'ended', kind: 'unauthenticated', reason: 'not_allowed' },
  { session: 'unreadable', kind: 'unavailable', reason: 'no_answer' },
] as const)(
  'API-25 API-137 API-140 a player stream whose session is $session is told nothing and counts as $reason',
  async ({ kind, reason }) => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const collect = recordStreams();
    const { listeners, subscribe } = listening();
    const { opened, session } = events(subscribe);
    const { sent, ended: stream } = await read(opened());
    session.now = { kind };

    listeners.announce(STORY);
    await vi.advanceTimersByTimeAsync(15_000);
    await turn();

    expect(sent).toStrictEqual([]);
    expect(stream.complete).toBe(true);
    await expect(collect()).resolves.toStrictEqual([
      open('participant', 0),
      ended('participant', reason),
    ]);
  },
);

test('API-99 a quiet player stream ends within 15 seconds of its session ending', async () => {
  mockTimeouts();
  const { subscribe } = listening();
  const { opened, session } = events(subscribe);
  const { ended: stream } = await read(opened());
  session.now = { kind: 'unauthenticated' };

  await vi.advanceTimersByTimeAsync(15_000);
  await turn();

  expect(stream.complete).toBe(true);
});

test('API-99 a quiet player stream whose session cannot be looked up stays one tick and ends at the next', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const { subscribe } = listening();
  const { opened, session } = events(subscribe);
  const { sent, ended: stream } = await read(opened());
  session.now = { kind: 'unavailable' };
  await vi.advanceTimersByTimeAsync(15_000);
  await turn();
  const afterOne = stream.complete;

  await vi.advanceTimersByTimeAsync(15_000);
  await turn();

  expect([afterOne, stream.complete]).toStrictEqual([false, true]);
  expect(sent).toStrictEqual([]);
});

test('API-39 SSE refuses before subscribing when the response object is missing', async () => {
  const { opened, calls } = events(undefined, { responding: false });
  await assert.rejects(opened, refusal('unavailable'));
  assert.equal(calls.length, 0);
});

test('API-4 without Story Play the stream answers unavailable', async () => {
  const { opened } = events(undefined, { playing: false });
  await assert.rejects(opened, refusal('unavailable'));
});

test('API-39 a refused subscription is refused before any stream', async () => {
  const { opened } = events(() => Promise.resolve({ refused: 'not_found' }));
  await assert.rejects(opened, refusal('not_found'));
});

test('API-66 a subscription over its limit reaches the error filter unchanged, before any stream', async () => {
  const full = new SubscriptionLimitReached();
  const { opened } = events(() => Promise.reject(full));
  await assert.rejects(opened, (error) => error === full);
});

test("API-38 API-65 Nest's signal ends the subscription", async () => {
  const seen: { signal?: AbortSignal } = {};
  const { opened, leave } = events((signal) => {
    seen.signal = signal;
    return Promise.resolve(notices());
  });
  await opened();
  assert.equal(seen.signal?.aborted, false);
  leave.abort();
  assert.equal(seen.signal.aborted, true);
});

test('API-24 the player stream takes its owner tag from the query', () => {
  assert.deepEqual(declared(StoryEventsController, 'events').guards, [
    'OwnerQueryTagGuard',
  ]);
});

test('API-136 API-137 a participant stream whose listener is refused counts as one, and why it ended', async () => {
  const collect = recordStreams();
  const { listeners, subscribe } = listening();
  const { opened } = events((signal) =>
    subscribe(signal, () => Promise.resolve(false)),
  );
  await read(opened());
  await expect(collect()).resolves.toStrictEqual([open('participant', 1)]);

  listeners.announce(STORY);
  await turn();

  await expect(collect()).resolves.toStrictEqual([
    open('participant', 0),
    ended('participant', 'not_allowed'),
  ]);
});

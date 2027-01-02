import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { aborted } from '../../../test/fixtures/stream-abort.js';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import {
  USER,
  sessionCheck,
} from '../../../test/fixtures/controller-session.js';
import { mockTimeouts } from '../../../test/fixtures/mocked-time.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import type { DevInspection } from '../story-play/story-play.providers.js';
import { EventStreamDrain } from '../story-play/event-stream-drain.state.js';
import { StreamFiguresClient } from '../story-play/stream-figures.client.js';
import {
  ended as endedSeries,
  open as openSeries,
  recordStreams,
} from '../../../test/fixtures/stream-figures.js';
import { DevEventsController } from './dev-events.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const ATTEMPT = '22222222-2222-4222-8222-222222222222';
const ACTOR = { userId: 'user-1' };
const turn = () => new Promise((resolve) => setImmediate(resolve));

type Inspection = DevInspection['inspection'];

const READY = {
  type: 'ready',
  storyId: STORY,
  developerId: 'user-1',
} as const;

/** As Story Play follows a story: `quiet` at each tick, until its signal fires. */
async function* changes(signal: AbortSignal) {
  await Promise.resolve();
  yield READY;
  yield { type: 'changed' } as const;
  for (;;) {
    try {
      await sleep(15_000, undefined, { signal });
    } catch {
      return 'left' as const;
    }
    yield { type: 'quiet' } as const;
  }
}

async function* batches() {
  await Promise.resolve();
  yield { step: 1, from: 1, to: 2, text: 'ab' };
}

function developer({
  events = (signal) => Promise.resolve(changes(signal)),
  preview = () => Promise.resolve(batches()),
  responding = true,
}: {
  events?: (signal: AbortSignal) => ReturnType<Inspection['events']>;
  preview?: () => ReturnType<Inspection['preview']>;
  responding?: boolean;
} = {}) {
  const calls: unknown[][] = [];
  const signals: AbortSignal[] = [];
  const { checks, session } = sessionCheck();
  const controller = new DevEventsController(
    {
      inspectors: ['user-1'],
      inspection: stub<Inspection>({
        events: (actor, storyId, signal) => {
          calls.push(['events', actor, storyId]);
          signals.push(signal);
          return events(signal);
        },
        preview: (actor, attemptId, signal) => {
          calls.push(['preview', actor, attemptId]);
          signals.push(signal);
          return preview();
        },
      }),
    },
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
  const open = (attempt?: string) =>
    controller.events(
      request,
      STORY,
      { owner: 'tag-1', ...(attempt !== undefined && { attempt }) },
      leave.signal,
    );
  return { open, calls, signals, leave, session };
}

/** What the stream sent before its quiet ticks were all that was left, then the reader leaves. */
async function read(opening: ReturnType<ReturnType<typeof developer>['open']>) {
  const sent: MessageEvent['data'][] = [];
  const ended = { complete: false };
  const subscription = (await opening).subscribe({
    // The wait the browser is told first carries no data (API-144).
    next: ({ data }) => data !== undefined && sent.push(data),
    complete: () => (ended.complete = true),
  });
  for (let pass = 0; pass < 5; pass += 1) {
    await turn();
  }
  subscription.unsubscribe();
  return { sent, ended };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test('API-40 SP-148 the stream is ready with the owner tag of the query, then changed per commit', async () => {
  const { open, calls, signals } = developer();
  const { sent } = await read(open());
  assert.deepEqual(sent, [
    { type: 'ready', owner: 'tag-1', storyId: STORY },
    { type: 'changed' },
  ]);
  assert.deepEqual(calls, [['events', ACTOR, STORY]]);
  assert.equal(signals[0]?.aborted, true);
});

test('SP-149 a stream that names an attempt also carries its preview batches', async () => {
  const { open, calls } = developer();
  const { sent } = await read(open(ATTEMPT));
  assert.equal(sent.length, 3);
  assert.ok(
    sent.some(
      (frame) =>
        JSON.stringify(frame) ===
        JSON.stringify({
          type: 'preview',
          attemptId: ATTEMPT,
          step: 1,
          from: 1,
          to: 2,
          text: 'ab',
        }),
    ),
  );
  assert.deepEqual(calls[1], ['preview', ACTOR, ATTEMPT]);
});

test('API-74 a refused preview is one preview-unavailable frame, not a refused stream', async () => {
  const { open } = developer({
    preview: () => Promise.resolve({ refused: 'not_found' }),
  });
  const { sent } = await read(open(ATTEMPT));
  assert.deepEqual(
    sent.filter((frame) => JSON.stringify(frame).includes('preview')),
    [{ type: 'preview-unavailable' }],
  );
});

test('API-25 a developer stream whose session ends while its source waits ends at the next heartbeat', async () => {
  mockTimeouts();
  const { open, session, signals } = developer();
  const sent: MessageEvent['data'][] = [];
  const ended = { complete: false };
  (await open()).subscribe({
    next: ({ data }) => data !== undefined && sent.push(data),
    complete: () => (ended.complete = true),
  });
  await turn();
  assert.equal(sent.length, 2);
  session.now = { kind: 'unauthenticated' };
  // Bounded: a stream that does not end fails here instead of waiting for ever.
  for (let heartbeat = 0; heartbeat < 3; heartbeat += 1) {
    vi.advanceTimersByTime(15_000);
    await turn();
  }
  assert.equal(sent.length, 2);
  assert.equal(ended.complete, true);
  assert.equal(signals[0]?.aborted, true);
});

test('API-21 API-39 a refused developer stream is the one 404, before any preview or stream', async () => {
  const { open, calls } = developer({
    events: () => Promise.resolve({ refused: 'not_found' }),
  });
  await assert.rejects(open(ATTEMPT), refusal('not_found'));
  assert.equal(calls.length, 1);
});

test('API-39 without a response object nothing is opened', async () => {
  const { open, calls } = developer({ responding: false });
  await assert.rejects(open(), refusal('unavailable'));
  assert.deepEqual(calls, []);
});

test("API-65 Nest's signal ends what the stream opened", async () => {
  const { open, signals, leave } = developer();
  await open(ATTEMPT);
  assert.deepEqual(
    signals.map((signal) => signal.aborted),
    [false, false],
  );
  leave.abort();
  assert.deepEqual(
    signals.map((signal) => signal.aborted),
    [true, true],
  );
});

test('API-14 API-24 API-90 the stream query takes an owner tag and a canonical attempt and nothing else', () => {
  const schema = parameterSchema(DevEventsController, 'events', 2);
  assert.equal(schema.safeParse({ owner: 't' }).success, true);
  for (const query of [
    {},
    { owner: '' },
    { owner: 't', attempt: 'x' },
    { owner: 't', cursor: 'c' },
  ]) {
    assert.equal(schema.safeParse(query).success, false, JSON.stringify(query));
  }
});

test('API-24 the developer stream takes its owner tag from the query', () => {
  assert.deepEqual(declared(DevEventsController, 'events').guards, [
    'OwnerQueryTagGuard',
  ]);
});

test("API-136 a developer's open stream counts by its kind", async () => {
  const collect = recordStreams();
  const { open, leave } = developer();

  const subscription = (await open()).subscribe();
  await turn();

  await expect(collect()).resolves.toStrictEqual([openSeries('developer', 1)]);
  subscription.unsubscribe();
  leave.abort();
});

test('API-103 a quiet event of the change stream is a heartbeat', async () => {
  mockTimeouts();
  const { open, leave } = developer();
  const sent: MessageEvent['data'][] = [];
  (await open()).subscribe({
    next: ({ data }) => data !== undefined && sent.push(data),
  });
  await turn();

  await vi.advanceTimersByTimeAsync(15_000);
  await turn();

  expect(sent.slice(2)).toStrictEqual([{ type: 'heartbeat' }]);
  leave.abort();
});

test.each([
  { why: 'refused', reason: 'not_allowed' },
  { why: 'unanswered', reason: 'no_answer' },
] as const)(
  'API-137 API-139 a developer stream whose change stream ends as $why ends whole, also while a preview waits, and counts $reason',
  async ({ why, reason }) => {
    mockTimeouts();
    const collect = recordStreams();
    async function* refusing() {
      await Promise.resolve();
      yield READY;
      return why;
    }
    const waiting = developer({
      events: () => Promise.resolve(refusing()),
      preview: () =>
        Promise.resolve({
          [Symbol.asyncIterator]: () => ({
            next: async () => {
              await aborted(waiting.signals[1] ?? new AbortController().signal);
              return { done: true as const, value: undefined };
            },
          }),
        }),
    });
    const sent: MessageEvent['data'][] = [];
    const stream = { complete: false };
    (await waiting.open(ATTEMPT)).subscribe({
      next: ({ data }) => data !== undefined && sent.push(data),
      complete: () => (stream.complete = true),
    });

    for (let tick = 0; tick < 3; tick += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      await turn();
    }

    expect(stream.complete).toBe(true);
    expect(sent).toStrictEqual([
      { type: 'ready', owner: 'tag-1', storyId: STORY },
    ]);
    await expect(collect()).resolves.toStrictEqual([
      openSeries('developer', 0),
      endedSeries('developer', reason),
    ]);
  },
);

test.each([
  { session: 'ended', kind: 'unauthenticated', reason: 'not_allowed' },
  { session: 'unreadable', kind: 'unavailable', reason: 'no_answer' },
] as const)(
  'API-142 no message of a developer stream is sent once its session is $session',
  async ({ kind, reason }) => {
    const collect = recordStreams();
    const { open, session } = developer();
    session.now = { kind };

    const { sent, ended } = await read(open(ATTEMPT));

    expect(sent).toStrictEqual([]);
    expect(ended.complete).toBe(true);
    await expect(collect()).resolves.toStrictEqual([
      openSeries('developer', 0),
      endedSeries('developer', reason),
    ]);
  },
);

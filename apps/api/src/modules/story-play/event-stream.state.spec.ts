import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import type { MessageEvent } from '@nestjs/common';
import type { ListenerEnd } from '@offscreen/cache';
import type { Response } from 'express';
import { aborted } from '../../../test/fixtures/stream-abort.js';
import { mockTimeouts } from '../../../test/fixtures/mocked-time.js';
import { stub } from '../../../test/fixtures/stub.js';
import {
  ended as endedSeries,
  open as openSeries,
  recordStreams,
} from '../../../test/fixtures/stream-figures.js';
import { EventStream } from './event-stream.state.js';
import { StreamFiguresClient } from './stream-figures.client.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));

function socket() {
  const drains = new EventEmitter();
  const state = { writableNeedDrain: false };
  const cut = { count: 0 };
  Object.assign(drains, { destroy: () => (cut.count += 1) });
  // `once` of node:events listens through the emitter's own members.
  Object.defineProperty(drains, 'writableNeedDrain', {
    get: () => state.writableNeedDrain,
  });
  const response = stub<Response>(drains as object as Partial<Response>);
  return { response, drains, state, cut };
}

type Items = AsyncIterable<number, ListenerEnd | undefined>;

/** A source of numbers that counts how many were taken from it. */
function source(count: number) {
  const pulled = { count: 0 };
  async function* items(): AsyncGenerator<number, undefined> {
    for (let item = 1; item <= count; item += 1) {
      await Promise.resolve();
      pulled.count = item;
      yield item;
    }
  }
  return { items: items(), pulled };
}

function open(
  items: Items = source(3).items,
  abort = new AbortController(),
  drain = new AbortController(),
) {
  const { response, drains, state, cut } = socket();
  const stream = new EventStream({
    response,
    abort,
    drain: drain.signal,
    figures: new StreamFiguresClient(),
    kind: 'participant',
  });
  const sent: unknown[] = [];
  /** What came before the items and carries no data: the wait the browser is told (API-144). */
  const waits: MessageEvent[] = [];
  const ended = { complete: false, failed: false };
  const subscribe = () =>
    stream
      .messages(items, (item) => ({ data: `n${String(item)}` }))
      .subscribe({
        next: (message: MessageEvent) => {
          if (message.retry === undefined) {
            sent.push(message.data ?? { comment: message.comment });
          } else {
            waits.push(message);
          }
        },
        complete: () => (ended.complete = true),
        error: () => (ended.failed = true),
      });
  return { subscribe, sent, waits, ended, abort, drain, drains, state, cut };
}

test('API-38 an event stream sends each item of its source and then ends', async () => {
  const { subscribe, sent, ended } = open();
  subscribe();
  await turn();
  assert.deepEqual(sent, ['n1', 'n2', 'n3']);
  assert.deepEqual(ended, { complete: true, failed: false });
});

test.each([
  { random: 0, wait: 1000 },
  { random: 0.5, wait: 5500 },
  { random: 0.999999, wait: 10_000 },
])(
  'API-144 before its first message a stream tells its browser to come back after $wait ms, and no data',
  async ({ random, wait }) => {
    vi.spyOn(Math, 'random').mockReturnValue(random);
    const { subscribe, sent, waits } = open();
    const order: number[] = [];
    const subscription = subscribe();
    order.push(waits.length, sent.length);
    await turn();
    subscription.unsubscribe();

    expect(order).toStrictEqual([1, 0]);
    expect(waits).toStrictEqual([{ retry: wait }]);
  },
);

test('API-38 nothing more is taken from the source until the socket has drained', async () => {
  const { items, pulled } = source(3);
  const { subscribe, sent, drains, state } = open(items);
  state.writableNeedDrain = true;
  subscribe();
  await turn();
  assert.equal(pulled.count, 1);
  assert.deepEqual(sent, ['n1']);
  state.writableNeedDrain = false;
  drains.emit('drain');
  await turn();
  assert.deepEqual(sent, ['n1', 'n2', 'n3']);
});

test('API-38 a reader that leaves aborts the source, also while the socket is full', async () => {
  const abort = new AbortController();
  const left = { source: false };
  async function* items(): AsyncGenerator<number, undefined> {
    try {
      yield 1;
      await aborted(abort.signal);
    } finally {
      left.source = true;
    }
  }
  const { subscribe, drains, state } = open(items(), abort);
  state.writableNeedDrain = true;
  const subscription = subscribe();
  await turn();
  state.writableNeedDrain = false;
  subscription.unsubscribe();
  assert.equal(abort.signal.aborted, true);
  await turn();
  // The wait for the socket ended with the abort, so nothing is left listening on it.
  assert.equal(drains.listenerCount('drain'), 0);
  assert.equal(left.source, true);
});

test('API-39 a stream whose source fails ends without sending anything of it', async () => {
  async function* failing(): AsyncGenerator<number, undefined> {
    yield 1;
    await Promise.resolve();
    throw new Error('SECRET');
  }
  const { subscribe, sent, ended } = open(failing());

  subscribe();
  await turn();

  expect(sent).toStrictEqual(['n1']);
  expect(ended).toStrictEqual({ complete: true, failed: false });
});

test('API-65 a drain ends an open stream without a payload, and aborts its source', async () => {
  const abort = new AbortController();
  async function* items(): AsyncGenerator<number, undefined> {
    yield 1;
    await aborted(abort.signal);
    yield 2;
  }
  const { subscribe, sent, ended, drain } = open(items(), abort);
  subscribe();
  await turn();

  drain.abort();
  await turn();

  expect(sent).toStrictEqual(['n1']);
  expect(ended).toStrictEqual({ complete: true, failed: false });
  expect(abort.signal.aborted).toBe(true);
});

test('API-65 API-144 a stream opened after the drain began tells only the wait, ends at once and takes nothing from its source', async () => {
  const { items, pulled } = source(3);
  const { subscribe, sent, waits, ended, abort, drain } = open(items);
  vi.spyOn(Math, 'random').mockReturnValue(0);
  drain.abort();

  subscribe();
  await turn();

  expect([waits, sent]).toStrictEqual([[{ retry: 1000 }], []]);
  expect(ended).toStrictEqual({ complete: true, failed: false });
  expect(pulled.count).toBe(0);
  expect(abort.signal.aborted).toBe(true);
});

test('API-65 a stream that has ended is not touched by a later drain', async () => {
  const { subscribe, sent, drain } = open(source(1).items);
  subscribe();
  await turn();

  drain.abort();

  expect(sent).toStrictEqual(['n1']);
});

/** A source with nothing to say, which ends when its signal fires and counts that it did. */
function quiet(abort: AbortController) {
  const left = { source: false };
  async function* items(): AsyncGenerator<number> {
    await aborted(abort.signal);
    left.source = true;
    yield* [];
  }
  return { items: items(), left };
}

/** A source which ends as a listener does, saying why. */
function ending(why: 'left' | 'refused' | 'unanswered' | undefined) {
  async function* items(): AsyncGenerator<number, typeof why> {
    await Promise.resolve();
    yield* [];
    return why;
  }
  return items();
}

type Opened = ReturnType<typeof open>;

const ends: {
  how: string;
  reason: string;
  opened: () => Opened;
  act?: (stream: Opened, subscription: { unsubscribe: () => void }) => void;
}[] = [
  {
    how: 'its reader leaves',
    reason: 'reader_left',
    opened: () => {
      const abort = new AbortController();
      return open(quiet(abort).items, abort);
    },
    act: (_, subscription) => {
      subscription.unsubscribe();
    },
  },
  {
    how: 'its source says the reader left',
    reason: 'reader_left',
    opened: () => open(ending('left')),
  },
  {
    how: 'its source says the right is gone',
    reason: 'not_allowed',
    opened: () => open(ending('refused')),
  },
  {
    how: 'its source says the check had no answer',
    reason: 'no_answer',
    opened: () => open(ending('unanswered')),
  },
  {
    how: 'the process stops',
    reason: 'stopping',
    opened: () => {
      const abort = new AbortController();
      return open(quiet(abort).items, abort);
    },
    act: ({ drain }) => {
      drain.abort();
    },
  },
  {
    how: 'its source throws',
    reason: 'source_failed',
    opened: () =>
      open({
        [Symbol.asyncIterator]: () => ({
          next: () => Promise.reject(new Error('SECRET')),
        }),
      }),
  },
  {
    how: 'its source ends without saying why',
    reason: 'source_failed',
    opened: () => open(ending(undefined)),
  },
];

test.each(ends)(
  'API-136 API-137 a stream is open until $how, which counts as $reason and nothing else',
  async ({ reason, opened, act }) => {
    const collect = recordStreams();
    const stream = opened();

    const subscription = stream.subscribe();
    if (act) {
      await turn();
      await expect(collect()).resolves.toStrictEqual([
        openSeries('participant', 1),
      ]);
      act(stream, subscription);
    }
    await turn();

    await expect(collect()).resolves.toStrictEqual([
      openSeries('participant', 0),
      endedSeries('participant', reason),
    ]);
  },
);

test('API-143 a connection that takes nothing for 30 seconds is cut off and its source is closed', async () => {
  mockTimeouts();
  const collect = recordStreams();
  const abort = new AbortController();
  async function* items(): AsyncGenerator<number, 'left'> {
    yield 1;
    await aborted(abort.signal);
    return 'left';
  }
  const { subscribe, state, cut, ended } = open(items(), abort);
  state.writableNeedDrain = true;
  subscribe();
  await turn();

  await vi.advanceTimersByTimeAsync(29_999);
  const before = cut.count;
  await vi.advanceTimersByTimeAsync(1);
  await turn();

  expect([before, cut.count]).toStrictEqual([0, 1]);
  expect(abort.signal.aborted).toBe(true);
  expect(ended.complete).toBe(true);
  await expect(collect()).resolves.toStrictEqual([
    openSeries('participant', 0),
    endedSeries('participant', 'reader_left'),
  ]);
});

test('API-143 a connection that takes more in time is not cut off later', async () => {
  mockTimeouts();
  const abort = new AbortController();
  async function* items(): AsyncGenerator<number, 'left'> {
    yield 1;
    await aborted(abort.signal);
    return 'left';
  }
  const { subscribe, state, drains, cut, ended } = open(items(), abort);
  state.writableNeedDrain = true;
  subscribe();
  await turn();

  await vi.advanceTimersByTimeAsync(29_000);
  state.writableNeedDrain = false;
  drains.emit('drain');
  await turn();
  await vi.advanceTimersByTimeAsync(30_000);

  expect([cut.count, ended.complete]).toStrictEqual([0, false]);
  abort.abort();
});

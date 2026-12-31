import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { SessionService, deriveOwnerTag } from '@offscreen/authn';
import { AuthOperations } from '../auth/auth-operations.state.js';
import {
  SessionCheckService,
  type AuthenticatedRequest,
} from '../auth/session-check.service.js';
import { aborted } from '../../../test/fixtures/stream-abort.js';
import { stub } from '../../../test/fixtures/stub.js';
import { EventStream } from './event-stream.state.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));

function socket() {
  const drains = new EventEmitter();
  const state = { writableNeedDrain: false };
  // `once` of node:events listens through the emitter's own members.
  Object.defineProperty(drains, 'writableNeedDrain', {
    get: () => state.writableNeedDrain,
  });
  const response = stub<Response>(drains as object as Partial<Response>);
  return { response, drains, state };
}

/** A source of numbers that counts how many were taken from it. */
function source(count: number) {
  const pulled = { count: 0 };
  async function* items() {
    for (let item = 1; item <= count; item += 1) {
      await Promise.resolve();
      pulled.count = item;
      yield item;
    }
  }
  return { items: items(), pulled };
}

function open(
  stillCurrent: () => Promise<boolean> = () => Promise.resolve(true),
  items: AsyncIterable<number> = source(3).items,
  abort = new AbortController(),
  drain = new AbortController(),
) {
  const { response, drains, state } = socket();
  const stream = new EventStream({
    response,
    abort,
    drain: drain.signal,
    stillCurrent,
  });
  const sent: unknown[] = [];
  const ended = { complete: false, failed: false };
  const subscribe = () =>
    stream
      .messages(items, (item) => `n${String(item)}`)
      .subscribe({
        next: ({ data, comment }: MessageEvent) =>
          sent.push(data ?? { comment }),
        complete: () => (ended.complete = true),
        error: () => (ended.failed = true),
      });
  return { subscribe, sent, ended, abort, drain, drains, state };
}

test('API-38 an event stream sends each item of its source and then ends', async () => {
  const { subscribe, sent, ended } = open();
  subscribe();
  await turn();
  assert.deepEqual(sent, ['n1', 'n2', 'n3']);
  assert.deepEqual(ended, { complete: true, failed: false });
});

test('API-25 an event stream ends when its session no longer stands', async () => {
  let checks = 0;
  const { items, pulled } = source(3);
  const { subscribe, sent, ended } = open(
    () => Promise.resolve((checks += 1) === 1),
    items,
  );
  subscribe();
  await turn();
  assert.deepEqual(sent, ['n1']);
  assert.equal(ended.complete, true);
  assert.equal(pulled.count, 2);
});

test('API-25 it ends also while closing its source waits for the abort signal', async () => {
  const abort = new AbortController();
  // As interleaved sources close: only once the pull still waiting on the signal has settled.
  const items: AsyncIterable<number> = {
    [Symbol.asyncIterator]: () => ({
      next: () => Promise.resolve({ done: false, value: 1 }),
      return: async () => {
        await aborted(abort.signal);
        return { done: true, value: undefined };
      },
    }),
  };
  const { subscribe, sent, ended } = open(
    () => Promise.resolve(false),
    items,
    abort,
  );
  subscribe();
  await turn();
  assert.deepEqual(sent, []);
  assert.equal(ended.complete, true);
  assert.equal(abort.signal.aborted, true);
});

test('API-38 nothing more is taken from the source until the socket has drained', async () => {
  const { items, pulled } = source(3);
  const { subscribe, sent, drains, state } = open(undefined, items);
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
  async function* items() {
    try {
      yield 1;
      await aborted(abort.signal);
    } finally {
      left.source = true;
    }
  }
  const { subscribe, drains, state } = open(undefined, items(), abort);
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

test('API-39 a stream whose source or session lookup fails ends without sending anything of it', async () => {
  async function* failing() {
    yield 1;
    await Promise.resolve();
    throw new Error('SECRET');
  }
  for (const [stillCurrent, items, expected] of [
    [() => Promise.resolve(true), failing(), ['n1']],
    [() => Promise.reject(new Error('SECRET')), source(1).items, []],
  ] as const) {
    const { subscribe, sent, ended } = open(stillCurrent, items);
    subscribe();
    await turn();
    assert.deepEqual(sent, expected);
    assert.deepEqual(ended, { complete: true, failed: false });
  }
});

test('API-65 a drain ends an open stream with a comment, which is no event, and aborts its source', async () => {
  const abort = new AbortController();
  async function* items() {
    yield 1;
    await aborted(abort.signal);
    yield 2;
  }
  const { subscribe, sent, ended, drain } = open(undefined, items(), abort);
  subscribe();
  await turn();

  drain.abort();
  await turn();

  expect(sent).toStrictEqual(['n1', { comment: '' }]);
  expect(ended).toStrictEqual({ complete: true, failed: false });
  expect(abort.signal.aborted).toBe(true);
});

test('API-65 a stream opened after the drain began ends at once and takes nothing from its source', async () => {
  const { items, pulled } = source(3);
  const { subscribe, sent, ended, abort, drain } = open(undefined, items);
  drain.abort();

  subscribe();
  await turn();

  expect(sent).toStrictEqual([{ comment: '' }]);
  expect(ended).toStrictEqual({ complete: true, failed: false });
  expect(pulled.count).toBe(0);
  expect(abort.signal.aborted).toBe(true);
});

test('API-65 a stream that has ended is not touched by a later drain', async () => {
  const { subscribe, sent, drain } = open(undefined, source(1).items);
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

test('API-99 a quiet stream whose session has ended closes and gives its place back', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    for (const end of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('SECRET')),
    ]) {
      let looks = 0;
      let session = () => Promise.resolve(true);
      const abort = new AbortController();
      const { items, left } = quiet(abort);
      const { subscribe, sent, ended } = open(
        () => {
          looks += 1;
          return session();
        },
        items,
        abort,
      );
      subscribe();
      vi.advanceTimersByTime(15_000);
      await turn();
      assert.equal(ended.complete, false);

      session = end;
      vi.advanceTimersByTime(15_000);
      await turn();
      assert.deepEqual(sent, [{ comment: '' }]);
      assert.deepEqual(ended, { complete: true, failed: false });
      assert.equal(left.source, true);

      vi.advanceTimersByTime(60_000);
      assert.equal(looks, 2);
    }
  } finally {
    vi.useRealTimers();
  }
});

test('API-18 API-25 an open stream of an account that closes releases nothing more and ends', async () => {
  type Source = ReturnType<ConstructorParameters<typeof SessionService>[0]>;
  const key = Buffer.alloc(32, 1);
  const found = {
    user: { id: 'u', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's', token: 't' },
  };
  const account = { closed: false };
  const sessions = new SessionService(
    () =>
      stub<Source>({
        api: stub<Source['api']>({
          getSession: () => Promise.resolve(found),
        }),
        ownerTagKey: key,
        accountTagKey: key,
      }),
    {
      readClosedAt: () =>
        Promise.resolve(account.closed ? new Date() : undefined),
    },
    { warn: () => undefined },
  );
  const request = stub<AuthenticatedRequest>({
    headers: { cookie: 'c=1' },
    user: {
      ...found.user,
      ownerTag: deriveOwnerTag(key, { userId: 'u', sessionId: 's' }),
      accountTag: 'a',
    },
  });
  async function* items() {
    yield 1;
    await Promise.resolve();
    account.closed = true;
    yield 2;
    yield 3;
  }
  const { subscribe, sent, ended } = open(
    new SessionCheckService(sessions, new AuthOperations()).stillStands(
      request,
    ),
    items(),
  );
  subscribe();
  await turn();
  await turn();
  assert.deepEqual(sent, ['n1']);
  assert.equal(ended.complete, true);
});

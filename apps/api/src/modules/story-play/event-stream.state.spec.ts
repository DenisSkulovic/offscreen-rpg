import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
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
) {
  const { response, drains, state } = socket();
  const stream = new EventStream({ response, abort, stillCurrent });
  const sent: MessageEvent['data'][] = [];
  const ended = { complete: false, failed: false };
  const subscribe = () =>
    stream
      .messages(items, (item) => `n${String(item)}`)
      .subscribe({
        next: (message) => sent.push(message.data),
        complete: () => (ended.complete = true),
        error: () => (ended.failed = true),
      });
  return { subscribe, sent, ended, abort, drains, state };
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

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { RedisClient } from '../../src/client.js';
import { createSubscriber } from '../../src/subscriber.js';

function fake() {
  const events = new EventEmitter();
  const channels = new Map<string, Set<(message: string) => void>>();
  let overrides: Record<string, unknown> = {};
  let destroyed = false;
  const connection = Object.assign(events, {
    connect: async () => {
      events.emit('ready');
    },
    subscribe: async (channel: string, listener: (message: string) => void) => {
      const set = channels.get(channel) ?? new Set();
      channels.set(channel, set.add(listener));
    },
    unsubscribe: async (
      channel: string,
      listener: (message: string) => void,
    ) => {
      channels.get(channel)?.delete(listener);
    },
    destroy: () => {
      destroyed = true;
    },
  });
  const client = {
    options: {
      commandOptions: { timeout: 100 },
      socket: { connectTimeout: 500, socketTimeout: 30_000 },
    },
    duplicate: (given: Record<string, unknown>) => {
      overrides = given;
      return connection;
    },
  } as unknown as RedisClient;
  return {
    client,
    events,
    channels,
    overrides: () => overrides,
    destroyed: () => destroyed,
  };
}

test('the duplicate drops the cache command and socket timeouts', () => {
  const redis = fake();
  createSubscriber(redis.client, () => undefined);
  assert.equal('commandOptions' in redis.overrides(), true);
  assert.equal(redis.overrides().commandOptions, undefined);
  assert.deepEqual(redis.overrides().socket, { connectTimeout: 500 });
});

test('messages reach the listener, a reconnect sends null, release is exact', async () => {
  const redis = fake();
  let reports = 0;
  const subscriber = createSubscriber(redis.client, () => {
    reports += 1;
    return undefined;
  });
  await subscriber.connect();
  const first: (string | null)[] = [];
  const second: (string | null)[] = [];
  const release = await subscriber.subscribe('a', (m) => first.push(m));
  await subscriber.subscribe('a', (m) => second.push(m));
  assert.deepEqual(first, [], 'the initial connection is not a reconnect');
  for (const listener of redis.channels.get('a')!) {
    listener('1');
  }
  redis.events.emit('error', new Error('drop'));
  redis.events.emit('ready');
  assert.deepEqual(first, ['1', null]);
  assert.deepEqual(second, ['1', null]);
  assert.equal(reports, 1);
  await release();
  redis.events.emit('ready');
  assert.deepEqual(first, ['1', null]);
  assert.equal(redis.channels.get('a')!.size, 1);
  subscriber.close();
  assert.equal(redis.destroyed(), true);
});

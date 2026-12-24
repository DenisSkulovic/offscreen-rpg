import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { RedisClient } from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import {
  redisPrototype,
  unconnectedRedis,
} from '../../test/fixtures/host-redis.js';
import { stub } from '../../test/fixtures/stub.js';
import { ProcessRedisClient, ProcessRedisLifecycle } from './redis.client.js';

test('API-29 without REDIS_URL there is no client', () => {
  assert.equal(
    new ProcessRedisClient().open(undefined, stub<Logger>({})),
    undefined,
  );
});

test('API-29 API-74 the client connects in the background and reports a failure with fixed text', async () => {
  let fail: (error: Error) => void = () => undefined;
  const connect = vi
    .spyOn(redisPrototype('connect'), 'connect')
    .mockImplementation(
      () =>
        new Promise<RedisClient>((_resolve, reject) => {
          fail = reject;
        }),
    );
  const warnings: unknown[][] = [];
  const logger = stub<Logger>({
    warn: (...record: unknown[]) => void warnings.push(record),
  });
  const redis = new ProcessRedisClient().open('redis://127.0.0.1:1', logger);
  assert.ok(redis);
  assert.equal(connect.mock.calls.length, 1);
  redis.emit('error', new Error('SECRET-CANARY'));
  fail(new Error('SECRET-CANARY'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(warnings, [
    ['redis connection error'],
    ['redis connection error'],
  ]);
});

test('API-59 closing destroys an open client only, also from the app shutdown', () => {
  for (const isOpen of [true, false]) {
    const redis = unconnectedRedis();
    vi.spyOn(redis, 'isOpen', 'get').mockImplementation(() => isOpen);
    const destroy = vi
      .spyOn(redis, 'destroy')
      .mockImplementation(() => undefined);
    new ProcessRedisClient().close(redis);
    new ProcessRedisLifecycle(redis).onApplicationShutdown();
    assert.equal(destroy.mock.calls.length, isOpen ? 2 : 0);
  }
  new ProcessRedisClient().close(undefined);
});

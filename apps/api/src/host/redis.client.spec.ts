import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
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

test('API-29 API-94 API-105 the client connects in the background and each report of it is one record', async () => {
  const connect = vi
    .spyOn(redisPrototype('connect'), 'connect')
    .mockImplementation(() => Promise.reject(new Error('ended')));
  const records: unknown[][] = [];
  const logger = stub<Logger>({
    warn: (...record: unknown[]) => void records.push(['warn', ...record]),
    info: (...record: unknown[]) => void records.push(['info', ...record]),
  });
  const redis = new ProcessRedisClient().open('redis://127.0.0.1:1', logger);
  assert.ok(redis);
  assert.equal(connect.mock.calls.length, 1);
  vi.spyOn(redis, 'isOpen', 'get').mockImplementation(() => true);
  redis.emit('error', new Error('SECRET-CANARY'));
  redis.emit('error', new Error('SECRET-CANARY'));
  redis.emit('ready');
  redis.emit('end');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(records, [
    ['warn', { report: 'unreachable' }, 'redis commands connection'],
    ['info', { report: 'restored' }, 'redis commands connection'],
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

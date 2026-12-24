import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { RedisSubscriber } from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import {
  answerDuplicate,
  redisPrototype,
  redisWithSubscriber,
  unconnectedRedis,
} from '../../../test/fixtures/host-redis.js';
import { stub } from '../../../test/fixtures/stub.js';
import { StoryHintsClient } from './story-hints.client.js';

function logger() {
  const lines: unknown[] = [];
  const record = (message: unknown) => void lines.push(message);
  return {
    lines,
    logger: stub<Logger>({ info: record, warn: record, error: record }),
  };
}

test('SP-180 a hint is content-free, and its failure is logged and fails nothing', async () => {
  const published: unknown[][] = [];
  const redis = unconnectedRedis();
  vi.spyOn(redis, 'publish').mockImplementation((...sent: unknown[]) => {
    published.push(sent);
    return Promise.reject(new Error('redis is down'));
  });
  const { lines, logger: log } = logger();
  await new StoryHintsClient(redis, log).publishHint('s1');
  assert.deepEqual(published, [['story:s1:hint', '1']]);
  assert.deepEqual(lines, ['story notice not sent']);
});

test('API-74 notices are received on their own connection, which close ends', async () => {
  const { redis, done } = redisWithSubscriber();
  const { lines, logger: log } = logger();
  const subscriber = new StoryHintsClient(redis, log).openSubscriber();
  const stop = () => Promise.resolve();
  const received = await subscriber.receive((notices: RedisSubscriber) => {
    assert.ok(notices);
    done.push('receiving');
    return Promise.resolve(stop);
  });
  assert.equal(received, stop);
  subscriber.close();
  assert.deepEqual(done, ['connected', 'receiving', 'destroyed']);
  assert.deepEqual(lines, []);
});

test('API-74 a subscriber that cannot connect or receive is reported and never rejects', async () => {
  for (const failing of ['connect', 'receive']) {
    const fail = () => Promise.reject(new Error('SECRET-CANARY'));
    const { redis, connection } = redisWithSubscriber(
      failing === 'connect' ? { connect: fail } : {},
    );
    const { lines, logger: log } = logger();
    const subscriber = new StoryHintsClient(redis, log).openSubscriber();
    const received = await subscriber.receive(
      failing === 'receive'
        ? fail
        : () => Promise.resolve(() => Promise.resolve()),
    );
    assert.equal(received, undefined, failing);
    connection.emit('error', new Error('SECRET-CANARY'));
    assert.deepEqual(
      lines,
      [
        ...(failing === 'connect' ? ['redis connection error'] : []),
        'story notices unavailable',
        'redis connection error',
      ],
      failing,
    );
  }
});

/** The preview client is made inside: its subscriber connection and its end are answered here. */
function previewWire(connect?: () => Promise<void>) {
  const wire = redisWithSubscriber(connect ? { connect } : {});
  answerDuplicate(redisPrototype('duplicate'), wire.connection);
  vi.spyOn(redisPrototype('destroy'), 'destroy').mockImplementation(() => {
    wire.done.push('client destroyed');
  });
  return wire;
}

test('API-74 previews are received on a client of their own, ended after what receives them', async () => {
  const { done, connection } = previewWire();
  const { lines, logger: log } = logger();
  const stop = await new StoryHintsClient(
    unconnectedRedis(),
    log,
  ).receivePreviews('redis://preview:x@127.0.0.1:1', () =>
    Promise.resolve(() => {
      done.push('stopped');
      return Promise.resolve();
    }),
  );
  connection.emit('error', new Error('SECRET-CANARY'));
  await stop?.();
  assert.deepEqual(done, [
    'connected',
    'stopped',
    'destroyed',
    'client destroyed',
  ]);
  assert.deepEqual(lines, ['preview connection error']);
});

test('API-74 a failing preview connection is reported, ended and never rejects', async () => {
  const { done } = previewWire(() =>
    Promise.reject(new Error('SECRET-CANARY')),
  );
  const { lines, logger: log } = logger();
  const stop = await new StoryHintsClient(
    unconnectedRedis(),
    log,
  ).receivePreviews('redis://preview:x@127.0.0.1:1', () =>
    Promise.reject(new Error('not reached')),
  );
  assert.equal(stop, undefined);
  assert.deepEqual(done, ['client destroyed']);
  assert.deepEqual(lines, ['preview connection error']);
});

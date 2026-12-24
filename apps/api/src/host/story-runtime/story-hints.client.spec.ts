import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RedisSubscriber } from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import {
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

test('SP-180 a hint is content-free, and its failure is logged and fails nothing', async (t) => {
  const published: unknown[][] = [];
  const redis = unconnectedRedis();
  t.mock.method(redis, 'publish', (...sent: unknown[]) => {
    published.push(sent);
    return Promise.reject(new Error('redis is down'));
  });
  const { lines, logger: log } = logger();
  await new StoryHintsClient(redis, log).publishHint('s1');
  assert.deepEqual(published, [['story:s1:hint', '1']]);
  assert.deepEqual(lines, ['story notice not sent']);
});

test('API-74 notices are received on their own connection, which close ends', async (t) => {
  const { redis, done } = redisWithSubscriber(t);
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

test('API-74 a subscriber that cannot connect or receive is reported and never rejects', async (t) => {
  for (const failing of ['connect', 'receive']) {
    const fail = () => Promise.reject(new Error('SECRET-CANARY'));
    const { redis, connection } = redisWithSubscriber(
      t,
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
function previewWire(
  t: Parameters<typeof redisWithSubscriber>[0],
  connect?: () => Promise<void>,
) {
  const wire = redisWithSubscriber(t, connect ? { connect } : {});
  t.mock.method(
    redisPrototype('duplicate'),
    'duplicate',
    () => wire.connection,
  );
  t.mock.method(redisPrototype('destroy'), 'destroy', () => {
    wire.done.push('client destroyed');
  });
  return wire;
}

test('API-74 previews are received on a client of their own, ended after what receives them', async (t) => {
  const { done, connection } = previewWire(t);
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

test('API-74 a failing preview connection is reported, ended and never rejects', async (t) => {
  const { done } = previewWire(t, () =>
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

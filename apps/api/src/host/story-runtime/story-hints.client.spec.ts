import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { RedisClient, RedisSubscriber } from '@offscreen/cache';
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
  const record = (...written: unknown[]) =>
    void lines.push(written.length === 1 ? written[0] : written);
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

const turn = () => new Promise((resolve) => setImmediate(resolve));

/** Lets an error event of a connection be an outage: open, and not ready. */
function fail(connection: RedisClient): void {
  vi.spyOn(connection, 'isOpen', 'get').mockImplementation(() => true);
  connection.emit('error', new Error('SECRET-CANARY'));
}

test('API-83 notices are received on their own connection, which close ends', async () => {
  const { redis, done } = redisWithSubscriber();
  const { lines, logger: log } = logger();
  const subscriber = new StoryHintsClient(redis, log).openSubscriber(
    (notices: RedisSubscriber) => {
      assert.ok(notices);
      done.push('receiving');
      return Promise.resolve();
    },
  );
  await turn();
  subscriber.close();
  assert.deepEqual(done, ['connected', 'receiving', 'destroyed']);
  assert.deepEqual(lines, []);
});

test('API-96 close ends the notices of a Redis that has not answered, without waiting and without a record', () => {
  const never = () => new Promise<void>(() => undefined);
  const { redis, done } = redisWithSubscriber({ connect: never });
  const { lines, logger: log } = logger();
  new StoryHintsClient(redis, log).openSubscriber(never).close();
  assert.deepEqual(done, ['destroyed']);
  assert.deepEqual(lines, []);
});

test.each([
  { failing: 'connect', done: ['destroyed'] },
  { failing: 'receive', done: ['connected', 'destroyed'] },
])(
  'API-94 API-105 a subscriber that cannot $failing is recorded, ended and never rejects, and its report names the connection',
  async ({ failing, done: expected }) => {
    const reject = () => Promise.reject(new Error('SECRET-CANARY'));
    const { redis, connection, done } = redisWithSubscriber(
      failing === 'connect' ? { connect: reject } : {},
    );
    const { lines, logger: log } = logger();
    new StoryHintsClient(redis, log).openSubscriber(
      failing === 'receive' ? reject : () => Promise.resolve(),
    );
    await turn();
    fail(connection);
    assert.deepEqual(done, expected);
    assert.deepEqual(lines, [
      'story notices unavailable',
      [{ report: 'unreachable' }, 'redis story notices connection'],
    ]);
  },
);

/** The preview client is made inside: its subscriber connection and its end are answered here. */
function previewWire(connect?: () => Promise<void>) {
  const wire = redisWithSubscriber(connect ? { connect } : {});
  answerDuplicate(redisPrototype('duplicate'), wire.connection);
  vi.spyOn(redisPrototype('destroy'), 'destroy').mockImplementation(() => {
    wire.done.push('client destroyed');
  });
  return wire;
}

const PREVIEWS = 'redis://preview:x@127.0.0.1:1';

test('API-74 API-105 previews are received on a client of their own, which close ends with them', async () => {
  const { done, connection } = previewWire();
  const { lines, logger: log } = logger();
  const previews = new StoryHintsClient(
    unconnectedRedis(),
    log,
  ).receivePreviews(PREVIEWS, () => {
    done.push('receiving');
    return Promise.resolve();
  });
  await turn();
  fail(connection);
  previews.close();
  assert.deepEqual(done, [
    'connected',
    'receiving',
    'destroyed',
    'client destroyed',
  ]);
  assert.deepEqual(lines, [
    [{ report: 'unreachable' }, 'redis previews connection'],
  ]);
});

test('API-94 a failing preview connection is recorded, ended and never rejects', async () => {
  const { done } = previewWire(() =>
    Promise.reject(new Error('SECRET-CANARY')),
  );
  const { lines, logger: log } = logger();
  const hints = new StoryHintsClient(unconnectedRedis(), log);
  assert.ok(
    hints.receivePreviews(PREVIEWS, () =>
      Promise.reject(new Error('not reached')),
    ),
  );
  await turn();
  assert.deepEqual(done, ['destroyed', 'client destroyed']);
  assert.deepEqual(lines, ['story previews unavailable']);
});

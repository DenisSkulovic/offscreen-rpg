import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { RedisReport } from '@offscreen/cache';
import { StoryNoticesClient } from './story-notices.client.js';

const CACHE = 'redis://cache@redis.test';
const PREVIEWS = 'redis://previews@redis.test';

/** The notices over fake Redis clients, which refuse to connect or to publish when told to. */
function notices(
  config: ConstructorParameters<typeof StoryNoticesClient>[0],
  failing = false,
) {
  const logged: string[] = [];
  const done: string[] = [];
  const reports = new Map<string, (word: RedisReport) => void>();
  const answer = () =>
    failing ? Promise.reject(new Error('secret')) : Promise.resolve(1);
  const client = new StoryNoticesClient(
    config,
    (message) => logged.push(message),
    (url, report) => {
      reports.set(url, (word) => {
        report(word);
      });
      return {
        connect: () => {
          done.push(`connect ${url}`);
          return answer();
        },
        publish: (channel: string, message: string) => {
          done.push(`publish ${url} ${channel} ${message}`);
          return answer();
        },
        destroy: () => {
          done.push(`destroy ${url}`);
        },
      };
    },
  );
  return { client, logged, done, reports };
}

test('WRK-52: the cache and the previews each connect as their own user, and both are closed', () => {
  const { client, done } = notices({
    REDIS_URL: CACHE,
    PREVIEW_REDIS_URL: PREVIEWS,
  });
  client.close();
  assert.deepEqual(done, [
    `connect ${CACHE}`,
    `connect ${PREVIEWS}`,
    `destroy ${CACHE}`,
    `destroy ${PREVIEWS}`,
  ]);
});

test('WRK-31: without Redis nothing connects and a hint is dropped', async () => {
  const { client, done, logged } = notices({});
  await client.publishHint('story-1');
  client.close();
  assert.equal(client.previews, undefined);
  assert.deepEqual([done, logged], [[], []]);
});

test('WRK-52: previews alone have a client, and a hint never travels on it', async () => {
  const { client, done } = notices({ PREVIEW_REDIS_URL: PREVIEWS });
  assert.ok(client.previews);
  await client.publishHint('story-1');
  assert.deepEqual(done, [`connect ${PREVIEWS}`]);
});

test('SP-180: a hint is content-free on the story’s channel of the cache', async () => {
  const { client, done } = notices({ REDIS_URL: CACHE });
  await client.publishHint('story-1');
  assert.equal(done.at(-1), `publish ${CACHE} story:story-1:hint 1`);
  assert.equal(client.previews, undefined);
});

test('WRK-31 SP-180: a Redis that fails fails nothing, and a lost hint writes no record', async () => {
  const { client, logged } = notices(
    { REDIS_URL: CACHE, PREVIEW_REDIS_URL: PREVIEWS },
    true,
  );
  await client.publishHint('story-1');
  assert.deepEqual(logged, []);
});

test('WRK-89: each report of a connection is one record that names the connection and the word', () => {
  const { logged, reports } = notices({
    REDIS_URL: CACHE,
    PREVIEW_REDIS_URL: PREVIEWS,
  });
  reports.get(CACHE)?.('lost');
  reports.get(PREVIEWS)?.('rejected');
  reports.get(CACHE)?.('restored');
  assert.deepEqual(logged, [
    'redis commands connection lost',
    'redis previews connection rejected',
    'redis commands connection restored',
  ]);
});

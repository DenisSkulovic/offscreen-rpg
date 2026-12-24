import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  const errors = new Map<string, () => void>();
  const answer = () =>
    failing ? Promise.reject(new Error('secret')) : Promise.resolve(1);
  const client = new StoryNoticesClient(
    config,
    (message) => logged.push(message),
    (url, onError) => {
      errors.set(url, () => {
        onError();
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
  return { client, logged, done, errors };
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

test('WRK-31 WRK-36 SP-180: a Redis that fails is a fixed diagnostic and fails nothing', async () => {
  const { client, logged, errors } = notices(
    { REDIS_URL: CACHE, PREVIEW_REDIS_URL: PREVIEWS },
    true,
  );
  await client.publishHint('story-1');
  assert.deepEqual(logged, [
    'redis connection error',
    'redis connection error',
    'story notice not sent',
  ]);
  errors.get(CACHE)?.();
  errors.get(PREVIEWS)?.();
  assert.deepEqual(logged.slice(3), ['redis error', 'redis error']);
});

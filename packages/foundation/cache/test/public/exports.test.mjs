import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build public contract: resolves the real package export map through the package's own name.

test('root exposes exactly the five runtime names', async () => {
  const api = await import('@offscreen/cache');
  assert.deepEqual(Object.keys(api).sort(), [
    'RedisDeadlineError',
    'createRedisClient',
    'createSubscriber',
    'readRedisConfig',
    'withRedisDeadline',
  ]);
  for (const value of Object.values(api))
    assert.equal(typeof value, 'function');
});

test('retired subpaths are not exported', async () => {
  for (const subpath of ['core', 'codecs', 'redis', 'strategies', 'memory']) {
    await assert.rejects(import(`@offscreen/cache/${subpath}`), {
      code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    });
  }
});

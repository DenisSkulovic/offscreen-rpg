import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('CA-23 the root exposes exactly the three runtime names', async () => {
  const api = await import('@offscreen/cache');
  assert.deepEqual(Object.keys(api).sort(), [
    'createRedisClient',
    'createSubscriber',
    'readRedisConfig',
  ]);
});

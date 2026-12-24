import assert from 'node:assert/strict';
import * as root from '@offscreen/cache';
import { test } from 'vitest';

// The built package, as a consumer resolves it.

test('CA-23 the root exposes exactly the three runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'createRedisClient',
    'createSubscriber',
    'readRedisConfig',
  ]);
});

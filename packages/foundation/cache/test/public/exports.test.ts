import * as cache from '@offscreen/cache';
import { expect, test } from 'vitest';

test('CA-23 the package exports exactly its four functions', () => {
  expect(Object.keys(cache).sort()).toStrictEqual([
    'createMemoryCache',
    'createRedisClient',
    'createSubscriber',
    'findRedisConfig',
  ]);
});

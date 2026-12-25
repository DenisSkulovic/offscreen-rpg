import * as cache from '@offscreen/cache';
import { expect, test } from 'vitest';

test('CA-23 the package exports exactly its three functions', () => {
  expect(Object.keys(cache).sort()).toStrictEqual([
    'createRedisClient',
    'createSubscriber',
    'findRedisConfig',
  ]);
});

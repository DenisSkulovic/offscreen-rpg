import * as cache from '@offscreen/cache';
import { expect, test } from 'vitest';

test('CA-23 the package exports exactly its four functions and LiveListeners', () => {
  expect(Object.keys(cache).sort()).toStrictEqual([
    'LiveListeners',
    'createMemoryCache',
    'createRedisClient',
    'createSubscriber',
    'findRedisConfig',
  ]);
});

test('CA-36 each call creates an empty cache of its own', () => {
  const options = { name: 'probe', maxBytes: 100, lifetimeMs: 1000 };
  const one = cache.createMemoryCache<{ size: number }>(options);
  const other = cache.createMemoryCache<{ size: number }>(options);

  one.keep('a', { size: 1 }, performance.now());

  expect(one.find('a')).toStrictEqual({ size: 1 });
  expect(other.find('a')).toBeUndefined();
});

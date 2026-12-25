import { expect, test } from 'vitest';

import { findRedisConfig } from './redis-config.rules.js';

const SECRET = 'SENTINEL-pw';

test('CA-1 an unset REDIS_URL means no Redis, whatever else is set', () => {
  const env: Record<string, string | undefined> = { OTHER: 'x' };

  expect(findRedisConfig(env)).toBeUndefined();
});

test.each([
  { url: 'redis://cache:s3cret@redis.internal:6379' },
  { url: 'redis://cache:s3cret@redis.internal:6379/0' },
  { url: 'rediss://cache:p%40ss%3Aword@redis.internal:6380' },
  { url: 'redis://app%2Fuser:pw@[::1]:6379/0' },
  { url: 'redis://cache:pw@127.0.0.1:1' },
  { url: 'redis://cache:pw@127.0.0.1:65535' },
])('CA-2 $url is returned unchanged', ({ url }) => {
  expect(findRedisConfig({ REDIS_URL: url })).toStrictEqual({ url });
});

test.each([
  { url: 'redis://cache:pw@redis.internal' },
  { url: 'redis://cache:pw@redis.internal/0' },
  { url: 'rediss://cache:pw@redis.internal:' },
])('CA-3 $url, which names no port, is accepted', ({ url }) => {
  expect(findRedisConfig({ REDIS_URL: url })).toStrictEqual({ url });
});

test.each([
  { wrong: 'an empty value', value: '' },
  { wrong: 'a blank value', value: ' ' },
  { wrong: 'a space at the end', value: `redis://cache:${SECRET}@host:6379 ` },
  { wrong: 'a line break', value: `redis://cache:${SECRET}@host:6379\n` },
  { wrong: 'a space in the host', value: `redis://cache:${SECRET}@ho st:6379` },
  {
    wrong: 'a control character',
    value: `redis://cache:${SECRET}@host:6379\u0000`,
  },
  { wrong: 'another scheme', value: `http://cache:${SECRET}@host:6379` },
  { wrong: 'no scheme', value: `cache:${SECRET}@host:6379` },
  { wrong: 'no host', value: `redis://cache:${SECRET}@:6379` },
  { wrong: 'port 0', value: `redis://cache:${SECRET}@host:0` },
  { wrong: 'a port over 65535', value: `redis://cache:${SECRET}@host:65536` },
  { wrong: 'database 1', value: `redis://cache:${SECRET}@host:6379/1` },
  {
    wrong: 'a longer path',
    value: `redis://cache:${SECRET}@host:6379/0/extra`,
  },
  { wrong: 'a query', value: `redis://cache:${SECRET}@host:6379?x=1` },
  { wrong: 'an empty query', value: `redis://cache:${SECRET}@host:6379?` },
  { wrong: 'a fragment', value: `redis://cache:${SECRET}@host:6379#frag` },
  { wrong: 'an empty fragment', value: `redis://cache:${SECRET}@host:6379#` },
  {
    wrong: 'an empty query after the database',
    value: `redis://cache:${SECRET}@host:6379/0?`,
  },
  { wrong: 'no user', value: `redis://:${SECRET}@host:6379` },
  { wrong: 'the default user', value: `redis://default:${SECRET}@host:6379` },
  {
    wrong: 'the default user, encoded',
    value: `redis://%64efault:${SECRET}@host:6379`,
  },
  { wrong: 'no password', value: 'redis://cache@host:6379' },
  { wrong: 'an empty password', value: 'redis://cache:@host:6379' },
  { wrong: 'a broken encoding', value: 'redis://cache:%E0%A4%A@host:6379' },
  {
    wrong: 'an encoded control character in the password',
    value: `redis://cache:%00${SECRET}@host:6379`,
  },
  {
    wrong: 'an encoded line break in the user',
    value: `redis://ca%0Ache:${SECRET}@host:6379`,
  },
])(
  'CA-4 a value with $wrong is refused with a fixed message and no cause',
  ({ value }) => {
    const read = () => findRedisConfig({ REDIS_URL: value });

    expect(read).toThrow(new Error('Invalid REDIS_URL configuration'));
  },
);

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readRedisConfig } from './redis-config.rules.js';

const read = (redisUrl?: string) =>
  readRedisConfig(redisUrl === undefined ? {} : { REDIS_URL: redisUrl });

test('CA-1 an unset REDIS_URL means no Redis; other variables are ignored', () => {
  assert.equal(readRedisConfig({}), undefined);
  assert.equal(read(undefined), undefined);
  const other: Record<string, string | undefined> = { OTHER: 'x' };
  assert.equal(readRedisConfig(other), undefined);
});

test('CA-2 a valid URL is returned unchanged', () => {
  for (const url of [
    'redis://cache:s3cret@redis.internal:6379',
    'redis://cache:s3cret@redis.internal:6379/0',
    'rediss://cache:p%40ss%3Aword@redis.internal:6380',
    'redis://app%2Fuser:pw@[::1]:6379/0',
    'redis://cache:pw@127.0.0.1:1',
    'redis://cache:pw@127.0.0.1:65535',
  ]) {
    assert.deepEqual(read(url), { url });
  }
});

test('CA-3 a URL without a port is accepted', () => {
  for (const url of [
    'redis://cache:pw@redis.internal',
    'redis://cache:pw@redis.internal/0',
    'rediss://cache:pw@redis.internal:',
  ]) {
    assert.deepEqual(read(url), { url });
  }
});

test('CA-4 any other value throws a fixed message with no value and no cause', () => {
  const secret = 'SENTINEL-pw';
  const invalid = [
    '',
    ' ',
    `redis://cache:${secret}@host:6379 `,
    `redis://cache:${secret}@host:6379\n`,
    `redis://cache:${secret}@ho st:6379`,
    `redis://cache:${secret}@host:6379\u0000`,
    `http://cache:${secret}@host:6379`,
    `cache:${secret}@host:6379`,
    `redis://cache:${secret}@:6379`,
    `redis://cache:${secret}@host:0`,
    `redis://cache:${secret}@host:65536`,
    `redis://cache:${secret}@host:6379/1`,
    `redis://cache:${secret}@host:6379/0/extra`,
    `redis://cache:${secret}@host:6379?x=1`,
    `redis://cache:${secret}@host:6379?`,
    `redis://cache:${secret}@host:6379#frag`,
    `redis://cache:${secret}@host:6379#`,
    `redis://cache:${secret}@host:6379/0?`,
    `redis://:${secret}@host:6379`,
    `redis://default:${secret}@host:6379`,
    `redis://%64efault:${secret}@host:6379`,
    'redis://cache@host:6379',
    'redis://cache:@host:6379',
    `redis://cache:%E0%A4%A@host:6379`,
    `redis://cache:%00${secret}@host:6379`,
    `redis://ca%0Ache:${secret}@host:6379`,
  ];
  for (const value of invalid) {
    assert.throws(
      () => read(value),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(
          error.message,
          'Invalid REDIS_URL configuration',
          JSON.stringify(value),
        );
        assert.equal('cause' in error, false);
        assert.equal(String(error).includes(secret), false);
        return true;
      },
      JSON.stringify(value),
    );
  }
});

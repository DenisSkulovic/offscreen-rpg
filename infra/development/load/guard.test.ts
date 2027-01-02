import { expect, test } from 'vitest';

import { refuseForeignRedis, refuseForeignServer } from './guard.ts';

const OWN = 'storyhand-load-1a2b3c4d';

test('DEV-72 accepts the server it has started itself', () => {
  expect(() => {
    refuseForeignServer(OWN, OWN);
  }).not.toThrow();
});

test.each([
  ['a server with no name, as the development database', '', OWN],
  ['the server of another checkout', 'storyhand-load-ffffffff', OWN],
  ['no server started', OWN, undefined],
  ['a name that it does not give', 'main', 'main'],
])('DEV-72 refuses %s', (_case, cluster, started) => {
  expect(() => {
    refuseForeignServer(cluster, started);
  }).toThrow('refuses');
});

test('DEV-97 accepts the Redis it has started itself, whose login has the name of the run as its password', () => {
  expect(() => {
    refuseForeignRedis(`redis://load:${OWN}@127.0.0.1:1234`, OWN);
  }).not.toThrow();
});

test.each([
  ['no address', undefined, OWN],
  ['an address without a password', 'redis://127.0.0.1:6379', OWN],
  ['another password', 'redis://load:local@127.0.0.1:6379', OWN],
  ['another machine', `redis://load:${OWN}@cache.example:6379`, OWN],
  ['a name that it does not give', 'redis://load:main@127.0.0.1:1', 'main'],
  ['no server started', `redis://load:${OWN}@127.0.0.1:1`, undefined],
])('DEV-97 refuses %s', (_case, url, started) => {
  expect(() => {
    refuseForeignRedis(url, started);
  }).toThrow('refuses');
});

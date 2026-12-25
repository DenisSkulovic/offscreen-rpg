import { expect, test } from 'vitest';

import { readServerUrl, toLoginUrls } from './test-server.rules.js';

const SERVER = 'postgres://postgres:p%40ss@127.0.0.1:55432/postgres';
const REFUSED =
  'DB_TEST_ADMIN_URL must name a disposable server on this machine, without parameters';

test.each([{ env: {} }, { env: { DB_TEST_ADMIN_URL: '' } }])(
  'DB-54 the variables $env are refused with the command that starts the services',
  ({ env }) => {
    const reading = () => readServerUrl(env);

    expect(reading).toThrow(
      /DB_TEST_ADMIN_URL is not set.*scripts\/test-services\.sh start/,
    );
  },
);

test.each([{ host: '127.0.0.1' }, { host: 'localhost' }, { host: '[::1]' }])(
  'DB-54 a server on this machine is accepted by the name $host',
  ({ host }) => {
    const url = `postgres://postgres:x@${host}:5432/postgres`;

    const read = readServerUrl({ DB_TEST_ADMIN_URL: url });

    expect(read).toBe(url);
  },
);

test.each([
  { url: 'postgres://postgres:secret@db.example.test:5432/postgres' },
  { url: 'postgres://postgres:secret@127.0.0.1.example.test/postgres' },
  { url: 'postgres://postgres:secret@127.0.0.1/postgres?host=db.example.test' },
  { url: 'postgres://postgres:secret@/postgres' },
  { url: 'secret' },
])('DB-54 the URL $url is refused without its value', ({ url }) => {
  const reading = () => readServerUrl({ DB_TEST_ADMIN_URL: url });

  expect(reading).toThrow(new Error(REFUSED));
});

test('DB-58 each login has its URL on the named database, the superuser keeping its own password', () => {
  const urls = toLoginUrls(SERVER, 'test_1');

  expect(urls).toStrictEqual({
    runtime: 'postgres://game_runtime:disposable@127.0.0.1:55432/test_1',
    owner: 'postgres://game_migrate:disposable@127.0.0.1:55432/test_1',
    admin: 'postgres://postgres:p%40ss@127.0.0.1:55432/test_1',
  });
});

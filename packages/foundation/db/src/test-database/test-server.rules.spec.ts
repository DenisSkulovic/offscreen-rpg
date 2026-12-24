import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readServerUrl, toLoginUrls } from './test-server.rules.js';

const SERVER = 'postgres://postgres:p%40ss@127.0.0.1:55432/postgres';

test('DB-54 an unset or empty variable is refused with the command that starts the services', () => {
  for (const env of [{}, { DB_TEST_ADMIN_URL: '' }]) {
    assert.throws(
      () => readServerUrl(env),
      /DB_TEST_ADMIN_URL is not set.*scripts\/test-services\.sh start/,
    );
  }
});

test('DB-54 a server on this machine is accepted by each of its names', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    const url = `postgres://postgres:x@${host}:5432/postgres`;
    assert.equal(readServerUrl({ DB_TEST_ADMIN_URL: url }), url);
  }
});

test('DB-54 any other host, a parameter that could name one, and no URL at all are refused without the value', () => {
  for (const url of [
    'postgres://postgres:secret@db.example.test:5432/postgres',
    'postgres://postgres:secret@127.0.0.1.example.test/postgres',
    'postgres://postgres:secret@127.0.0.1/postgres?host=db.example.test',
    'postgres://postgres:secret@/postgres',
    'secret',
  ]) {
    assert.throws(
      () => readServerUrl({ DB_TEST_ADMIN_URL: url }),
      (error: Error) =>
        error.message.includes(
          'must name a disposable server on this machine',
        ) && !error.message.includes('secret'),
      url,
    );
  }
});

test('DB-58 each login has its URL on the named database, the superuser keeping its own password', () => {
  assert.deepEqual(toLoginUrls(SERVER, 'test_1'), {
    runtime: 'postgres://game_runtime:disposable@127.0.0.1:55432/test_1',
    owner: 'postgres://game_migrate:disposable@127.0.0.1:55432/test_1',
    admin: 'postgres://postgres:p%40ss@127.0.0.1:55432/test_1',
  });
});

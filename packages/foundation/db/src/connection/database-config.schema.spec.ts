import assert from 'node:assert/strict';
import { test } from 'node:test';

import { databaseEnvSchema } from './database-config.schema.js';

const DATABASE_URL = 'postgresql://localhost/game';

test('DB-2 the URL is a PostgreSQL URL that names a host and a database', () => {
  for (const [url, accepted] of [
    ['postgres://localhost/game', true],
    ['postgresql://localhost/game', true],
    ['mysql://localhost/game', false],
    ['postgresql:///game', false],
    ['postgresql://localhost/', false],
    ['postgresql://localhost', false],
  ] as const) {
    assert.equal(
      databaseEnvSchema.safeParse({ DATABASE_URL: url }).success,
      accepted,
      url,
    );
  }
});

test('DB-1 DB-2 each pool and timeout variable is a whole number within its range', () => {
  for (const [name, most] of [
    ['DB_POOL_MAX', 100],
    ['DB_CONNECT_TIMEOUT_MS', 60_000],
    ['DB_STATEMENT_TIMEOUT_MS', 300_000],
    ['DB_IDLE_TRANSACTION_TIMEOUT_MS', 300_000],
  ] as const) {
    const parse = (value: string) =>
      databaseEnvSchema.safeParse({ DATABASE_URL, [name]: value });
    for (const value of [1, most]) {
      assert.equal(parse(String(value)).data?.[name], value, name);
    }
    for (const value of ['0', String(most + 1), '', ' 5', '-1', '1.5', '1e1']) {
      assert.equal(parse(value).success, false, `${name}=${value}`);
    }
  }
});

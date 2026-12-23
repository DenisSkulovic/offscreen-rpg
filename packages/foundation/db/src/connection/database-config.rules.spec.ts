import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDatabaseConfig } from './database-config.rules.js';

const url = 'postgresql://user:supersecret@localhost/secret_db';

test('DB-1 unset optional variables take the policy defaults', () => {
  assert.deepEqual(readDatabaseConfig({ DATABASE_URL: url }), {
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 2000,
    statement_timeout: 10000,
    idle_in_transaction_session_timeout: 10000,
    query_timeout: 11000,
    idleTimeoutMillis: 30000,
    maxLifetimeSeconds: 1800,
  });
});

test('DB-42 the host-given application name is set on the connection settings', () => {
  assert.equal(
    readDatabaseConfig({ DATABASE_URL: url }, 'api').application_name,
    'api',
  );
});

test('DB-1 set optional variables are used', () => {
  const config = readDatabaseConfig({
    DATABASE_URL: url,
    DB_POOL_MAX: '2',
    DB_CONNECT_TIMEOUT_MS: '500',
    DB_STATEMENT_TIMEOUT_MS: '300',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
  });
  assert.equal(config.max, 2);
  assert.equal(config.connectionTimeoutMillis, 500);
  assert.equal(config.statement_timeout, 300);
  assert.equal(config.idle_in_transaction_session_timeout, 400);
});

test('DB-2 a missing or non-PostgreSQL URL is refused by name, never by value', () => {
  for (const value of [
    undefined,
    '',
    'https://user:supersecret@host/db',
    'postgres://host',
    'supersecret',
  ]) {
    assert.throws(() => readDatabaseConfig({ DATABASE_URL: value }), {
      message: 'Invalid database configuration: DATABASE_URL',
    });
  }
});

test('DB-2 pool and timeout values outside their range are refused by name, never by value', () => {
  for (const [name, value] of [
    ['DB_POOL_MAX', '0'],
    ['DB_POOL_MAX', '-1'],
    ['DB_POOL_MAX', '101'],
    ['DB_POOL_MAX', '1.2'],
    ['DB_POOL_MAX', 'unlimited'],
    ['DB_CONNECT_TIMEOUT_MS', '0'],
    ['DB_STATEMENT_TIMEOUT_MS', '0'],
    ['DB_IDLE_TRANSACTION_TIMEOUT_MS', '0'],
  ] as const) {
    assert.throws(
      () => readDatabaseConfig({ DATABASE_URL: url, [name]: value }),
      (error: Error) => {
        assert.equal(error.message, `Invalid database configuration: ${name}`);
        assert.doesNotMatch(error.message, /supersecret|secret_db/);
        return true;
      },
    );
  }
});

test('DB-42 without an application name the settings carry none', () => {
  assert.ok(!('application_name' in readDatabaseConfig({ DATABASE_URL: url })));
});

test('DB-1 the query deadline follows the configured statement timeout by the margin', () => {
  const config = readDatabaseConfig({
    DATABASE_URL: url,
    DB_STATEMENT_TIMEOUT_MS: '300',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
  });
  assert.equal(config.query_timeout, 1300);
});

test('DB-2 every invalid variable is named', () => {
  assert.throws(
    () => readDatabaseConfig({ DATABASE_URL: 'x', DB_POOL_MAX: '0' }),
    { message: 'Invalid database configuration: DATABASE_URL, DB_POOL_MAX' },
  );
});

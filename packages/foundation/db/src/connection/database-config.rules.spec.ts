import { expect, test } from 'vitest';

import { readDatabaseConfig } from './database-config.rules.js';

const URL = 'postgresql://user:supersecret@localhost/secret_db';
const DEFAULTS = {
  connectionString: URL,
  max: 5,
  connectionTimeoutMillis: 2000,
  statement_timeout: 10_000,
  idle_in_transaction_session_timeout: 10_000,
  query_timeout: 11_000,
  idleTimeoutMillis: 30_000,
  maxLifetimeSeconds: 1800,
};

test('DB-1 unset optional variables take the policy defaults', () => {
  const config = readDatabaseConfig({ DATABASE_URL: URL });

  expect(config).toStrictEqual(DEFAULTS);
});

test('DB-42 the host-given application name is set on the connection settings', () => {
  const config = readDatabaseConfig({ DATABASE_URL: URL }, 'api');

  expect(config.application_name).toBe('api');
});

test('DB-42 without an application name the settings carry none', () => {
  const config = readDatabaseConfig({ DATABASE_URL: URL });

  expect(config).not.toHaveProperty('application_name');
});

test('DB-1 set optional variables are used', () => {
  const env = {
    DATABASE_URL: URL,
    DB_POOL_MAX: '2',
    DB_CONNECT_TIMEOUT_MS: '500',
    DB_STATEMENT_TIMEOUT_MS: '300',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
  };

  const config = readDatabaseConfig(env);

  expect(config).toMatchObject({
    max: 2,
    connectionTimeoutMillis: 500,
    statement_timeout: 300,
    idle_in_transaction_session_timeout: 400,
  });
});

test('DB-1 the query deadline follows the configured statement timeout by the margin', () => {
  const env = {
    DATABASE_URL: URL,
    DB_STATEMENT_TIMEOUT_MS: '300',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
  };

  const config = readDatabaseConfig(env);

  expect(config.query_timeout).toBe(1300);
});

test.each([
  { url: undefined },
  { url: '' },
  { url: 'https://user:supersecret@host/db' },
  { url: 'postgres://host' },
  { url: 'supersecret' },
])(
  'DB-2 the URL $url, missing or not PostgreSQL, is refused by name, never by value',
  ({ url }) => {
    const reading = () => readDatabaseConfig({ DATABASE_URL: url });

    expect(reading).toThrow(
      new Error('Invalid database configuration: DATABASE_URL'),
    );
  },
);

test.each([
  { name: 'DB_POOL_MAX', value: '0' },
  { name: 'DB_POOL_MAX', value: '-1' },
  { name: 'DB_POOL_MAX', value: '101' },
  { name: 'DB_POOL_MAX', value: '1.2' },
  { name: 'DB_POOL_MAX', value: 'unlimited' },
  { name: 'DB_CONNECT_TIMEOUT_MS', value: '0' },
  { name: 'DB_STATEMENT_TIMEOUT_MS', value: '0' },
  { name: 'DB_IDLE_TRANSACTION_TIMEOUT_MS', value: '0' },
])(
  'DB-2 $name=$value, outside its range, is refused by name, never by value',
  ({ name, value }) => {
    const reading = () =>
      readDatabaseConfig({ DATABASE_URL: URL, [name]: value });

    expect(reading).toThrow(
      new Error(`Invalid database configuration: ${name}`),
    );
  },
);

test('DB-2 every invalid variable is named', () => {
  const reading = () =>
    readDatabaseConfig({ DATABASE_URL: 'x', DB_POOL_MAX: '0' });

  expect(reading).toThrow(
    new Error('Invalid database configuration: DATABASE_URL, DB_POOL_MAX'),
  );
});

// (not built)
test.todo(
  'DB-72 a URL with a parameter other than its TLS settings is refused by name',
);

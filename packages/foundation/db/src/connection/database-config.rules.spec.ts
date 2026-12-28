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
  options: '-c transaction_timeout=60000',
  idleTimeoutMillis: 30_000,
  maxLifetimeSeconds: 1800,
};

test('DB-1 DB-76 unset optional variables take the policy defaults', () => {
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
    DB_TRANSACTION_TIMEOUT_MS: '900',
  };

  const config = readDatabaseConfig(env);

  expect(config).toMatchObject({
    options: '-c transaction_timeout=900',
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
  { name: 'DB_TRANSACTION_TIMEOUT_MS', value: '0' },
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

test('DB-72 the TLS settings of the URL are accepted', () => {
  const url = `${URL}?sslmode=require&sslrootcert=a&sslcert=b&sslkey=c`;

  const config = readDatabaseConfig({ DATABASE_URL: url });

  expect(config.connectionString).toBe(url);
});

test.each([
  { query: 'statement_timeout=0', named: 'parameter statement_timeout' },
  { query: 'query_timeout=0', named: 'parameter query_timeout' },
  { query: 'options=-c%20supersecret', named: 'parameter options' },
  { query: 'host=supersecret', named: 'parameter host' },
  {
    query: 'application_name=supersecret',
    named: 'parameter application_name',
  },
  { query: 'sslmode=require&SSLMODE=x', named: 'parameter SSLMODE' },
  { query: 'ssl=true', named: 'parameter ssl' },
  {
    query: 'sslmode=require&user=supersecret&user=other&dbname=supersecret',
    named: 'parameters user, dbname',
  },
])(
  'DB-72 DB-78 a URL with ?$query is refused, naming the parameter and never a value',
  ({ query, named }) => {
    const reading = () =>
      readDatabaseConfig({ DATABASE_URL: `${URL}?${query}` });

    expect(reading).toThrow(
      new Error(`Invalid database configuration: DATABASE_URL (${named})`),
    );
  },
);

test('DB-78 a name that may be a piece of the password leaves every parameter unnamed', () => {
  // An unencoded "/" in the password turns the rest of the address into a path and a query.
  const reading = () =>
    readDatabaseConfig({
      DATABASE_URL: 'postgresql://u:5/a?supersecret&x@localhost/game',
    });

  expect(reading).toThrow(
    new Error('Invalid database configuration: DATABASE_URL'),
  );
});

test.each([
  { url: 'postgresql://u:5/a?hunter=x@localhost/game' },
  { url: 'postgresql://localhost/game?host=a&user=b@c' },
])(
  'DB-78 no parameter is named when an "@" follows the "?": $url',
  ({ url }) => {
    const reading = () => readDatabaseConfig({ DATABASE_URL: url });

    expect(reading).toThrow(
      new Error('Invalid database configuration: DATABASE_URL'),
    );
  },
);

test('DB-78 the parameters are named beside the other invalid variables', () => {
  const reading = () =>
    readDatabaseConfig({
      DATABASE_URL: `${URL}?host=x`,
      DB_POOL_MAX: '0',
    });

  expect(reading).toThrow(
    new Error(
      'Invalid database configuration: DATABASE_URL (parameter host), DB_POOL_MAX',
    ),
  );
});

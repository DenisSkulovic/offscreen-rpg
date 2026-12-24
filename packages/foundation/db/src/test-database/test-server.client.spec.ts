/**
 * Specification: what is prepared on the test server, in which order, and what a failure leaves.
 * A server that already has the roles or the template cannot show most of it.
 */
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  spyOnConnect,
  spyOnEnd,
  spyOnQuery,
} from '../../test/fixtures/pg-calls.js';
import { createMigrationService } from '../migrations/migration.module.js';
import { scriptedDatabase, type ExpectedStatement } from '../testing/index.js';
import { MigrationHistoryClient } from './migration-history.client.js';
import { nameTemplate } from './migration-history.rules.js';
import { TestServerClient } from './test-server.client.js';
import { TestServerRepository } from './test-server.repository.js';

const HISTORY = { 'a.sql': 'one' };
const TEMPLATE = nameTemplate(HISTORY);
const bothRoles: ExpectedStatement = {
  statement: 'FROM pg_roles',
  answer: [{ rolname: 'game_migrate' }, { rolname: 'game_runtime' }],
};

/** The server client over a scripted session; `log` is each statement and migration, in order. */
async function serverAnswering(
  expected: readonly ExpectedStatement[],
  migrate = () => Promise.resolve(),
) {
  const log: string[] = [];
  const { db } = scriptedDatabase([
    { statement: 'pg_advisory_lock' },
    { statement: 'pg_advisory_unlock' },
    ...expected,
  ]);
  const session = await db.$client.connect();
  spyOnConnect();
  const end = spyOnEnd();
  spyOnQuery((asked, values) => {
    const text = typeof asked === 'string' ? asked : asked.text;
    log.push(text.trim().split('\n')[0]?.replace(TEMPLATE, 'TEMPLATE') ?? '');
    return session.query(asked, values);
  });
  const histories = new MigrationHistoryClient('/no-such-history');
  vi.spyOn(histories, 'read').mockReturnValue(HISTORY);
  vi.spyOn(histories, 'lendAsFolder').mockImplementation((_, work) =>
    work('/lent'),
  );
  const migrations = createMigrationService();
  const apply = vi
    .spyOn(migrations, 'applyMigrations')
    .mockImplementation(() => {
      log.push('the history applied');
      return migrate();
    });
  const server = new TestServerClient(
    'postgres://postgres:x@127.0.0.1:1/postgres',
    new TestServerRepository(),
    histories,
    migrations,
  );
  return { server, log, apply, end };
}

const LOCK = 'SELECT pg_advisory_lock($1)';
const UNLOCK = 'SELECT pg_advisory_unlock($1)';
const ROLES = 'SELECT rolname FROM pg_roles WHERE rolname = ANY($1)';
const FINISHED =
  'SELECT 1 FROM pg_database WHERE datname = $1 AND NOT datallowconn';
const COPY = 'CREATE DATABASE test_1 TEMPLATE TEMPLATE';
const rightsOn = (name: string) =>
  `REVOKE CONNECT, TEMPORARY ON DATABASE ${name} FROM PUBLIC;`;

test('DB-55 DB-56 a server that has the roles and a finished template only copies it, outside the lock', async () => {
  const { server, log } = await serverAnswering([
    bothRoles,
    { statement: 'NOT datallowconn', values: [TEMPLATE], answer: [{}] },
    { statement: 'CREATE DATABASE test_1' },
    { statement: 'ON DATABASE test_1' },
  ]);
  await server.createCopy('test_1');
  assert.deepEqual(log, [
    LOCK,
    ROLES,
    FINISHED,
    UNLOCK,
    COPY,
    rightsOn('test_1'),
  ]);
});

test('DB-55 an unfinished template is dropped and made anew, and the mark comes last', async () => {
  const { server, log, apply, end } = await serverAnswering([
    bothRoles,
    { statement: 'NOT datallowconn' },
    { statement: 'DROP DATABASE' },
    { statement: 'CREATE DATABASE' },
    { statement: 'REVOKE CONNECT' },
    { statement: 'REVOKE CREATE ON SCHEMA' },
    { statement: 'ALLOW_CONNECTIONS false' },
  ]);
  await server.createCopy('test_1');
  assert.deepEqual(log, [
    LOCK,
    ROLES,
    FINISHED,
    'DROP DATABASE IF EXISTS TEMPLATE WITH (FORCE)',
    'CREATE DATABASE TEMPLATE TEMPLATE template1',
    rightsOn('TEMPLATE'),
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC;',
    'the history applied',
    'ALTER DATABASE TEMPLATE ALLOW_CONNECTIONS false',
    UNLOCK,
    COPY,
    rightsOn('test_1'),
  ]);
  assert.deepEqual(apply.mock.calls, [
    [
      {
        connectionString: `postgres://game_migrate:disposable@127.0.0.1:1/${TEMPLATE}`,
        expectedDatabase: TEMPLATE,
        expectedRole: 'game_migrate',
      },
      '/lent',
    ],
  ]);
  // PostgreSQL refuses to copy a database that still has a session.
  assert.equal(end.mock.calls.length, 1);
});

test('DB-56 only the role the server lacks is created', async () => {
  const { server, log } = await serverAnswering([
    { statement: 'FROM pg_roles', answer: [{ rolname: 'game_migrate' }] },
    { statement: 'CREATE ROLE game_runtime LOGIN NOSUPERUSER' },
    { statement: 'NOT datallowconn', answer: [{}] },
    { statement: 'CREATE DATABASE test_1' },
    { statement: 'ON DATABASE test_1' },
  ]);
  await server.createCopy('test_1');
  assert.equal(log.filter((text) => text.startsWith('CREATE ROLE')).length, 1);
});

test('DB-53 the lock is released when a role cannot be created, and nothing is copied', async () => {
  const failure = new Error('no role');
  const { server, log } = await serverAnswering([
    { statement: 'FROM pg_roles' },
    { statement: 'CREATE ROLE game_migrate', answer: failure },
  ]);
  await assert.rejects(server.createCopy('test_1'), failure);
  assert.equal(log.at(-1), UNLOCK);
});

test('DB-53 DB-55 a history that fails leaves the template unmarked, and releases the lock', async () => {
  const failure = new Error('migration failed');
  const { server, log } = await serverAnswering(
    [
      bothRoles,
      { statement: 'NOT datallowconn' },
      { statement: 'DROP DATABASE' },
      { statement: 'CREATE DATABASE' },
      { statement: 'REVOKE CONNECT' },
      { statement: 'REVOKE CREATE ON SCHEMA' },
    ],
    () => Promise.reject(failure),
  );
  await assert.rejects(server.createCopy('test_1'), failure);
  assert.deepEqual(log.slice(-2), ['the history applied', UNLOCK]);
});

test('DB-53 DB-55 a schema that cannot be prepared ends its session and releases the lock', async () => {
  const failure = new Error('no grant');
  const { server, log, apply, end } = await serverAnswering([
    bothRoles,
    { statement: 'NOT datallowconn' },
    { statement: 'DROP DATABASE' },
    { statement: 'CREATE DATABASE' },
    { statement: 'REVOKE CONNECT' },
    { statement: 'REVOKE CREATE ON SCHEMA', answer: failure },
  ]);
  await assert.rejects(server.createCopy('test_1'), failure);
  assert.equal(end.mock.calls.length, 1);
  assert.equal(apply.mock.calls.length, 0);
  assert.equal(log.at(-1), UNLOCK);
});

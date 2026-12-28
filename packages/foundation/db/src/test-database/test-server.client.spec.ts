/**
 * Specification: what is prepared on the test server, in which order, and what a failure leaves.
 * A server that already has the roles or the template cannot show most of it.
 */
import { expect, test, vi } from 'vitest';

import {
  spyOnConnect,
  spyOnEnd,
  spyOnQuery,
} from '../../test/fixtures/pg-calls.js';
import { scriptedDatabase } from '../testing/index.js';
import type { ExpectedStatement } from '../testing/index.js';
import type { MigrationHistory } from './migration-history.rules.js';
import { nameTemplate } from './migration-history.rules.js';
import { TestServerClient } from './test-server.client.js';
import { TestServerRepository } from './test-server.repository.js';

const HISTORY = { 'a.sql': 'one' };
const TEMPLATE = nameTemplate(HISTORY);
const BOTH_ROLES: ExpectedStatement = {
  statement: 'FROM pg_roles',
  answer: [{ rolname: 'game_migrate' }, { rolname: 'game_runtime' }],
};
/** A server with both roles and no finished template, through the schema of the new one. */
const UNPREPARED: readonly ExpectedStatement[] = [
  BOTH_ROLES,
  { statement: 'NOT datallowconn' },
  { statement: 'DROP DATABASE' },
  { statement: 'CREATE DATABASE' },
  { statement: 'REVOKE CONNECT' },
];
const LOCK = 'SELECT pg_advisory_lock($1)';
const UNLOCK = 'SELECT pg_advisory_unlock($1)';
const ROLES = 'SELECT rolname FROM pg_roles WHERE rolname = ANY ($1)';
const FINISHED =
  'SELECT 1 FROM pg_database WHERE datname = $1 AND NOT datallowconn';
const COPY = 'CREATE DATABASE test_1 TEMPLATE TEMPLATE';

function makeRightsOn(name: string): string {
  return `REVOKE CONNECT, TEMPORARY ON DATABASE ${name} FROM PUBLIC;`;
}

/** The server client over a scripted session; `log` is each statement and migration, in order. */
async function setup(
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
    // The first statement of the text, on one line.
    const [first = ''] = text
      .trim()
      .replaceAll(/\s+/g, ' ')
      .split(/(?<=;)/);
    log.push(first.replace(TEMPLATE, 'TEMPLATE'));
    return session.query(asked, values);
  });
  const histories = {
    read: () => HISTORY,
    lendAsFolder: (
      _: MigrationHistory,
      work: (folder: string) => Promise<void>,
    ) => work('/lent'),
  };
  const migrations = {
    applyMigrations: vi.fn((_target: object, _folder: string) => {
      log.push('the history applied');
      // A database made from a template is never ahead of its history.
      return migrate().then(() => 0);
    }),
  };
  const server = new TestServerClient(
    'postgres://postgres:x@127.0.0.1:1/postgres',
    new TestServerRepository(),
    histories,
    migrations,
  );
  return { TestServerClient: server, log, migrations, end };
}

test('DB-55 DB-56 a server that has the roles and a finished template only copies it, outside the lock', async () => {
  const { TestServerClient: server, log } = await setup([
    BOTH_ROLES,
    { statement: 'NOT datallowconn', values: [TEMPLATE], answer: [{}] },
    { statement: 'CREATE DATABASE test_1' },
    { statement: 'ON DATABASE test_1' },
  ]);

  await server.createCopy('test_1');

  expect(log).toStrictEqual([
    LOCK,
    ROLES,
    FINISHED,
    UNLOCK,
    COPY,
    makeRightsOn('test_1'),
  ]);
});

test('DB-73 an unfinished template is dropped and made anew, and the mark comes last', async () => {
  const {
    TestServerClient: server,
    log,
    migrations,
    end,
  } = await setup([
    ...UNPREPARED,
    { statement: 'REVOKE CREATE ON SCHEMA' },
    { statement: 'ALLOW_CONNECTIONS false' },
  ]);

  await server.createCopy('test_1');

  expect(log).toStrictEqual([
    LOCK,
    ROLES,
    FINISHED,
    'DROP DATABASE IF EXISTS TEMPLATE WITH (FORCE)',
    'CREATE DATABASE TEMPLATE TEMPLATE template1',
    makeRightsOn('TEMPLATE'),
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC;',
    'the history applied',
    'ALTER DATABASE TEMPLATE ALLOW_CONNECTIONS false',
    UNLOCK,
    COPY,
    makeRightsOn('test_1'),
  ]);
  expect(migrations.applyMigrations.mock.calls).toStrictEqual([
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
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-56 only the role the server lacks is created', async () => {
  const { TestServerClient: server, log } = await setup([
    { statement: 'FROM pg_roles', answer: [{ rolname: 'game_migrate' }] },
    { statement: 'CREATE ROLE game_runtime LOGIN NOSUPERUSER' },
    { statement: 'NOT datallowconn', answer: [{}] },
    { statement: 'CREATE DATABASE test_1' },
    { statement: 'ON DATABASE test_1' },
  ]);

  await server.createCopy('test_1');

  expect(log.filter((text) => text.startsWith('CREATE ROLE'))).toHaveLength(1);
});

test('DB-53 the lock is released when a role cannot be created, and nothing is copied', async () => {
  const failure = new Error('no role');
  const { TestServerClient: server, log } = await setup([
    { statement: 'FROM pg_roles' },
    { statement: 'CREATE ROLE game_migrate', answer: failure },
  ]);

  const copying = server.createCopy('test_1');

  await expect(copying).rejects.toBe(failure);
  expect(log.at(-1)).toBe(UNLOCK);
});

test('DB-53 DB-73 a history that fails leaves the template unmarked, and releases the lock', async () => {
  const failure = new Error('migration failed');
  const { TestServerClient: server, log } = await setup(
    [...UNPREPARED, { statement: 'REVOKE CREATE ON SCHEMA' }],
    () => Promise.reject(failure),
  );

  const copying = server.createCopy('test_1');

  await expect(copying).rejects.toBe(failure);
  expect(log.slice(-2)).toStrictEqual(['the history applied', UNLOCK]);
});

test('DB-53 DB-73 a schema that cannot be prepared ends its session and releases the lock', async () => {
  const failure = new Error('no grant');
  const {
    TestServerClient: server,
    log,
    migrations,
    end,
  } = await setup([
    ...UNPREPARED,
    { statement: 'REVOKE CREATE ON SCHEMA', answer: failure },
  ]);

  const copying = server.createCopy('test_1');

  await expect(copying).rejects.toBe(failure);
  expect(end.mock.calls).toHaveLength(1);
  expect(migrations.applyMigrations.mock.calls).toStrictEqual([]);
  expect(log.at(-1)).toBe(UNLOCK);
});

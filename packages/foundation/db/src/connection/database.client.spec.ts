import { EventEmitter } from 'node:events';

import { sql, TransactionRollbackError } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';

import { must } from '../../test/fixtures/must.js';
import { spyOnConnect } from '../../test/fixtures/pg-calls.js';
import { serverRefusal } from '../../test/fixtures/server-refusal.js';
import { readDatabaseConfig } from './database-config.rules.js';
import { DatabaseClient } from './database.client.js';
import type { Db } from './database.client.js';
import { createDatabase } from './database.module.js';
import { readDatabaseFailure } from './database-failure.rules.js';

// Port 1 refuses connections at once: nothing here reaches a database.
const URL = 'postgresql://u:p@127.0.0.1:1/x';
const CONFIG = readDatabaseConfig({ DATABASE_URL: URL });

/** What the scripted server answers, and what the transaction's callback does. */
interface Script {
  readonly failBegin?: boolean;
  readonly failRollback?: boolean;
  readonly failCommit?: boolean;
  readonly commitAnswer?: string;
  /** What the callback throws, when present. */
  readonly throws?: unknown;
  readonly connectionErrorDuringCallback?: boolean;
  readonly config?: Parameters<Db['transaction']>[1];
}

/**
 * `db.transaction` on the pooled client, with an injected connection, so no PostgreSQL is
 * needed. The behavior on a real server is in test/integration. The pooled client is
 * corrected by the repository's pinned Drizzle patch (see the README); these cases fail if
 * the patch is lost.
 */
function setup(script: Script = {}) {
  const statements: string[] = [];
  /** The first word of each statement. */
  const commands: string[] = [];
  /** One entry per release: true when the connection was destroyed. */
  const releases: boolean[] = [];
  const callback = vi.fn();
  const connection = Object.assign(new EventEmitter(), {
    query: (query: string | { text: string }) => {
      const text = (typeof query === 'string' ? query : query.text).trim();
      const command = must(text.split(/\s+/)[0]).toUpperCase();
      statements.push(text);
      commands.push(command);
      const failing = {
        BEGIN: script.failBegin,
        ROLLBACK: script.failRollback,
        COMMIT: script.failCommit,
      };
      if (Reflect.get(failing, command) === true) {
        return Promise.reject(new Error(`${command} failed`));
      }
      return Promise.resolve({
        command:
          command === 'COMMIT' ? (script.commitAnswer ?? command) : command,
        rows: [],
        rowCount: 0,
        fields: [],
        oid: 0,
      });
    },
    release: (destroy?: unknown) => releases.push(Boolean(destroy)),
  });
  const database = new DatabaseClient(CONFIG, () => undefined);
  Reflect.set(database.db.$client, 'connect', () =>
    Promise.resolve(connection),
  );
  function transact(): Promise<string> {
    return database.db.transaction(async (tx) => {
      callback();
      await tx.execute(sql`
  SELECT
    1
`);
      if (script.connectionErrorDuringCallback === true) {
        connection.emit('error', new Error('socket closed'));
      }
      if ('throws' in script) {
        throw script.throws;
      }
      return 'value';
    }, script.config);
  }
  return {
    DatabaseClient: database,
    transact,
    statements,
    commands,
    releases,
    callback,
  };
}

test('DB-3 DB-9 creating a database opens no connection and exposes the pool counts', () => {
  const { DatabaseClient: database } = setup();

  const pool = database.db.$client;

  expect([pool.totalCount, pool.idleCount, pool.waitingCount]).toStrictEqual([
    0, 0, 0,
  ]);
});

test('DB-5 an idle connection error reaches the sink, and a throwing sink is ignored', () => {
  const seen: Error[] = [];
  const database = createDatabase(CONFIG, (error) => {
    seen.push(error);
    throw new Error('the sink failed');
  });
  const failure = new Error('connection lost');

  database.db.$client.emit('error', failure, undefined);

  expect(seen).toStrictEqual([failure]);
});

test('DB-8 close is idempotent', async () => {
  const { DatabaseClient: database } = setup();
  const first = database.close();

  const second = database.close();

  expect(second).toBe(first);
  await first;
});

test('DB-8 the pool refuses work after close', async () => {
  const database = new DatabaseClient(CONFIG, () => undefined);
  await database.close();

  const check = database.checkConnection();

  await expect(check).rejects.toThrow(
    'Cannot use a pool after calling end on the pool',
  );
});

test('DB-3 the operations are properties of the database, so a copy of it keeps them', () => {
  const { DatabaseClient: database } = setup();

  // A host copies the database with spread to add its own cleanup to close (OBS-18), and a
  // spread takes exactly the own properties that Object.keys lists.
  const own = Object.keys(database);

  expect(
    own.filter((name) => ['db', 'checkConnection', 'close'].includes(name)),
  ).toStrictEqual(['db', 'checkConnection', 'close']);
});

test('DB-11 DB-15 success commits once, returns the value and returns the connection', async () => {
  const { transact, commands, releases } = setup();

  const value = await transact();

  expect(value).toBe('value');
  expect(commands).toStrictEqual(['BEGIN', 'SELECT', 'COMMIT']);
  expect(releases).toStrictEqual([false]);
});

test('DB-11 the requested isolation level and access mode begin the transaction', async () => {
  const { transact, statements } = setup({
    config: { isolationLevel: 'repeatable read', accessMode: 'read only' },
  });

  await transact();

  expect(statements[0]).toMatch(
    /^begin isolation level repeatable read read only$/i,
  );
});

test('DB-15 a failed begin skips the callback and destroys the connection', async () => {
  const { transact, commands, releases, callback } = setup({
    failBegin: true,
  });

  const transaction = transact();

  await expect(transaction).rejects.toBeInstanceOf(Error);
  expect(commands).toStrictEqual(['BEGIN']);
  expect(callback.mock.calls).toStrictEqual([]);
  expect(releases).toStrictEqual([true]);
});

test('DB-12 DB-15 a failed callback rolls back, rejects with its error and reuses the connection', async () => {
  const thrown = new Error('callback');
  const { transact, commands, releases } = setup({ throws: thrown });

  const transaction = transact();

  await expect(transaction).rejects.toBe(thrown);
  expect(commands).toStrictEqual(['BEGIN', 'SELECT', 'ROLLBACK']);
  expect(releases).toStrictEqual([false]);
});

test('DB-12 a thrown value that is not an Error is preserved', async () => {
  const { transact } = setup({ throws: undefined });

  const transaction = transact();

  await expect(transaction).rejects.toBeUndefined();
});

test('DB-12 DB-15 a failed rollback keeps the callback error and destroys the connection', async () => {
  const thrown = new Error('callback');
  const { transact, releases } = setup({ throws: thrown, failRollback: true });

  const transaction = transact();

  await expect(transaction).rejects.toBe(thrown);
  expect(releases).toStrictEqual([true]);
});

test('DB-13 DB-15 DB-37 a failed commit is not followed by a rollback or a retry and destroys the connection', async () => {
  const { transact, commands, releases } = setup({ failCommit: true });

  const transaction = transact();

  await expect(transaction).rejects.toHaveProperty(
    'cause',
    new Error('COMMIT failed'),
  );
  expect(commands).toStrictEqual(['BEGIN', 'SELECT', 'COMMIT']);
  expect(releases).toStrictEqual([true]);
});

test('DB-13 a rollback answer to the commit rejects with TransactionRollbackError', async () => {
  const { transact, releases } = setup({ commitAnswer: 'ROLLBACK' });

  const transaction = transact();

  await expect(transaction).rejects.toBeInstanceOf(TransactionRollbackError);
  expect(releases).toStrictEqual([false]);
});

test('DB-13 DB-15 any other answer to the commit is not success and destroys the connection', async () => {
  const { transact, releases } = setup({ commitAnswer: 'SELECT' });

  const transaction = transact();

  await expect(transaction).rejects.toBeInstanceOf(Error);
  expect(releases).toStrictEqual([true]);
});

test('DB-15 DB-16 a connection error during the callback prevents the commit and reuse', async () => {
  const { transact, commands, releases } = setup({
    connectionErrorDuringCallback: true,
  });

  const transaction = transact();

  await expect(transaction).rejects.toThrow('socket closed');
  expect(commands).toStrictEqual(['BEGIN', 'SELECT']);
  expect(releases).toStrictEqual([true]);
});

test('DB-3 DB-4 DB-39 the pool runs with the given connection settings', () => {
  const given = readDatabaseConfig(
    {
      DATABASE_URL: URL,
      DB_POOL_MAX: '7',
      DB_CONNECT_TIMEOUT_MS: '500',
      DB_STATEMENT_TIMEOUT_MS: '300',
      DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
    },
    'api',
  );

  const database = createDatabase(given, () => undefined);

  expect(database.db.$client.options).toMatchObject({
    connectionString: URL,
    max: 7,
    connectionTimeoutMillis: 500,
    statement_timeout: 300,
    idle_in_transaction_session_timeout: 400,
    query_timeout: 1300,
    idleTimeoutMillis: 30_000,
    maxLifetimeSeconds: 1800,
    application_name: 'api',
  });
});

test('DB-6 DB-40 the check asks one read-only query under the probe deadline', async () => {
  const { DatabaseClient: database } = setup();
  const query = vi.fn((_asked: unknown) => Promise.resolve());
  Reflect.set(database.db.$client, 'query', query);

  await database.checkConnection();

  expect(query.mock.calls).toStrictEqual([
    [{ text: 'SELECT 1', query_timeout: 1000 }],
  ]);
});

test('DB-6 the check rejects with the failure of its query', async () => {
  const { DatabaseClient: database } = setup();
  const failure = new Error('no answer');
  Reflect.set(database.db.$client, 'query', () => Promise.reject(failure));

  const check = database.checkConnection();

  await expect(check).rejects.toBe(failure);
});

test('DB-38 a transaction logs no SQL', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { transact, commands } = setup();

  await transact();

  expect(commands).toContain('SELECT');
  expect(log.mock.calls).toStrictEqual([]);
});

test('DB-68 the error of a refused statement leads to the code, the severity and the constraint', async () => {
  const { DatabaseClient: database } = setup();
  Reflect.set(database.db.$client, 'query', () =>
    Promise.reject(serverRefusal('words')),
  );

  const statement = database.db.execute(sql`
  SELECT
    1
`);

  await expect(statement).rejects.toMatchObject({
    cause: {
      code: '23514',
      severity: 'ERROR',
      constraint: 'story_text_check',
    },
  });
});

test.each([
  {
    asked: 'a statement',
    ask: (database: DatabaseClient) =>
      database.db.execute(sql`
  SELECT
    1
`),
  },
  {
    asked: 'a transaction',
    ask: (database: DatabaseClient) =>
      database.db.transaction(() => Promise.resolve()),
  },
  {
    asked: 'the probe',
    ask: (database: DatabaseClient) => database.checkConnection(),
  },
])(
  'DB-71 DB-81 $asked for which no connection can be had says NO_CONNECTION',
  async ({ ask }) => {
    spyOnConnect((...args: unknown[]) => {
      const [connected] = args;
      if (typeof connected === 'function') {
        process.nextTick(() => {
          Reflect.apply(connected, undefined, [new Error('refused')]);
        });
      }
    });
    const database = new DatabaseClient(CONFIG, () => undefined);

    const failure: unknown = await ask(database).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(readDatabaseFailure(failure)).toStrictEqual({
      kind: 'no_connection',
    });
    await database.close();
  },
);

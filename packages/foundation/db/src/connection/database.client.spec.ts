import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test, vi } from 'vitest';
import { sql, TransactionRollbackError } from 'drizzle-orm';

import { must } from '../../test/fixtures/must.js';
import { readDatabaseConfig } from './database-config.rules.js';
import { DatabaseClient, type Db } from './database.client.js';
import { createDatabase } from './database.module.js';

// Port 1 refuses connections at once: nothing here reaches a database.
const config = readDatabaseConfig({
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
});

test('DB-3 DB-9 creating a database opens no connection and exposes the pool counts', async () => {
  const database = new DatabaseClient(config, () => {
    void 0;
  });
  const pool = database.db.$client;
  assert.equal(pool.totalCount, 0);
  assert.equal(pool.idleCount, 0);
  assert.equal(pool.waitingCount, 0);
  await database.close();
});

test('DB-5 an idle connection error reaches the sink, and a throwing sink is ignored', async () => {
  const seen: Error[] = [];
  const database = createDatabase(config, (error) => {
    seen.push(error);
    throw new Error('the sink failed');
  });
  const failure = new Error('connection lost');
  database.db.$client.emit('error', failure, undefined);
  assert.deepEqual(seen, [failure]);
  await database.close();
});

test('DB-8 close is idempotent and the pool refuses work after close', async () => {
  const database = new DatabaseClient(config, () => {
    void 0;
  });
  const first = database.close();
  assert.equal(database.close(), first);
  await first;
  await assert.rejects(database.checkConnection());
});

test('DB-3 the operations are properties of the database, so a copy of it keeps them', async () => {
  const database = new DatabaseClient(config, () => {
    void 0;
  });
  // A host copies the database with spread to add its own cleanup to close (OBS-18).
  assert.deepEqual(
    Object.keys(database).filter((name) =>
      ['db', 'checkConnection', 'close'].includes(name),
    ),
    ['db', 'checkConnection', 'close'],
  );
  await database.close();
});

/**
 * `db.transaction` on the pooled client, with an injected connection: what the server
 * answers is scripted, so no PostgreSQL is needed. The behavior on a real server is in
 * test/integration. The pooled client is corrected by the repository's pinned Drizzle patch
 * (see the README); these tests fail if the patch is lost.
 */
interface Script {
  failBegin?: boolean;
  failRollback?: boolean;
  failCommit?: boolean;
  commitAnswer?: string;
  /** What the callback throws, when present. */
  throws?: unknown;
  connectionErrorDuringCallback?: boolean;
  config?: Parameters<Db['transaction']>[1];
}

async function transact(script: Script = {}) {
  const statements: string[] = [];
  /** One entry per release: true when the connection was destroyed. */
  const releases: boolean[] = [];
  let callbackRuns = 0;
  const connection = Object.assign(new EventEmitter(), {
    query: (query: string | { text: string }) => {
      const text = (typeof query === 'string' ? query : query.text).trim();
      statements.push(text);
      const command = must(text.split(/\s+/)[0]).toUpperCase();
      if (
        (command === 'BEGIN' && script.failBegin) ||
        (command === 'ROLLBACK' && script.failRollback) ||
        (command === 'COMMIT' && script.failCommit)
      ) {
        return Promise.reject(new Error(`${command} failed`));
      }
      const answer =
        command === 'COMMIT' && script.commitAnswer
          ? script.commitAnswer
          : command;
      return Promise.resolve({
        command: answer,
        rows: [],
        rowCount: 0,
        fields: [],
        oid: 0,
      });
    },
    release: (destroy?: unknown) => releases.push(Boolean(destroy)),
  });

  const database = new DatabaseClient(
    readDatabaseConfig({ DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x' }),
    () => {
      void 0;
    },
  );
  Reflect.set(database.db.$client, 'connect', () =>
    Promise.resolve(connection),
  );
  let outcome: { value?: string; error?: unknown };
  try {
    const value = await database.db.transaction(async (tx) => {
      callbackRuns++;
      await tx.execute(sql`select 1`);
      if (script.connectionErrorDuringCallback) {
        connection.emit('error', new Error('socket closed'));
      }
      if ('throws' in script) {
        throw script.throws;
      }
      return 'value';
    }, script.config);
    outcome = { value };
  } catch (error) {
    outcome = { error };
  } finally {
    await database.close();
  }
  const commands = statements.map((s) => must(s.split(/\s+/)[0]).toUpperCase());
  return { statements, commands, releases, callbackRuns, outcome };
}

test('DB-11 DB-15 success commits once, returns the value and returns the connection', async () => {
  const r = await transact();
  assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'COMMIT']);
  assert.equal(r.outcome.value, 'value');
  assert.deepEqual(r.releases, [false]);
});

test('DB-11 the requested isolation level and access mode begin the transaction', async () => {
  const r = await transact({
    config: { isolationLevel: 'repeatable read', accessMode: 'read only' },
  });
  assert.match(
    must(r.statements[0]),
    /^begin isolation level repeatable read read only$/i,
  );
});

test('DB-15 a failed begin skips the callback and destroys the connection', async () => {
  const r = await transact({ failBegin: true });
  assert.deepEqual(r.commands, ['BEGIN']);
  assert.equal(r.callbackRuns, 0);
  assert.ok(r.outcome.error instanceof Error);
  assert.deepEqual(r.releases, [true]);
});

test('DB-12 DB-15 a failed callback rolls back, rejects with its error and reuses the connection', async () => {
  const thrown = new Error('callback');
  const r = await transact({ throws: thrown });
  assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'ROLLBACK']);
  assert.equal(r.outcome.error, thrown);
  assert.deepEqual(r.releases, [false]);
});

test('DB-12 a thrown value that is not an Error is preserved', async () => {
  const r = await transact({ throws: undefined });
  assert.ok('error' in r.outcome);
  assert.equal(r.outcome.error, undefined);
});

test('DB-12 DB-15 a failed rollback keeps the callback error and destroys the connection', async () => {
  const thrown = new Error('callback');
  const r = await transact({ throws: thrown, failRollback: true });
  assert.equal(r.outcome.error, thrown);
  assert.deepEqual(r.releases, [true]);
});

test('DB-13 DB-15 DB-37 a failed commit is not followed by a rollback or a retry and destroys the connection', async () => {
  const r = await transact({ failCommit: true });
  assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'COMMIT']);
  assert.ok(r.outcome.error instanceof Error);
  assert.match(String(r.outcome.error.cause), /COMMIT failed/);
  assert.deepEqual(r.releases, [true]);
});

test('DB-13 a rollback answer to the commit rejects with TransactionRollbackError', async () => {
  const r = await transact({ commitAnswer: 'ROLLBACK' });
  assert.ok(r.outcome.error instanceof TransactionRollbackError);
  assert.deepEqual(r.releases, [false]);
});

test('DB-13 DB-15 any other answer to the commit is not success and destroys the connection', async () => {
  const r = await transact({ commitAnswer: 'SELECT' });
  assert.ok(r.outcome.error instanceof Error);
  assert.ok(!('value' in r.outcome));
  assert.deepEqual(r.releases, [true]);
});

test('DB-15 DB-16 a connection error during the callback prevents the commit and reuse', async () => {
  const r = await transact({ connectionErrorDuringCallback: true });
  assert.deepEqual(r.commands, ['BEGIN', 'SELECT']);
  assert.ok(r.outcome.error instanceof Error);
  assert.match(r.outcome.error.message, /socket closed/);
  assert.deepEqual(r.releases, [true]);
});

test('DB-3 DB-4 DB-39 the pool runs with the given connection settings', async () => {
  const given = readDatabaseConfig(
    {
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
      DB_POOL_MAX: '7',
      DB_CONNECT_TIMEOUT_MS: '500',
      DB_STATEMENT_TIMEOUT_MS: '300',
      DB_IDLE_TRANSACTION_TIMEOUT_MS: '400',
    },
    'api',
  );
  const database = createDatabase(given, () => {
    void 0;
  });
  const options: object = database.db.$client.options;
  for (const [name, value] of Object.entries(given)) {
    assert.equal(Reflect.get(options, name), value, name);
  }
  await database.close();
});

test('DB-6 DB-40 the check asks one read-only query under the probe deadline and rejects with its failure', async () => {
  const database = new DatabaseClient(config, () => {
    void 0;
  });
  const failure = new Error('no answer');
  const asked: unknown[] = [];
  vi.spyOn(database.db.$client, 'query').mockImplementation(
    (query: unknown): unknown => {
      asked.push(query);
      return asked.length === 1 ? Promise.resolve() : Promise.reject(failure);
    },
  );
  await database.checkConnection();
  await assert.rejects(database.checkConnection(), failure);
  assert.deepEqual(asked[0], { text: 'SELECT 1', query_timeout: 1000 });
  await database.close();
});

test('DB-38 a transaction logs no SQL', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await transact();
  assert.equal(log.mock.calls.length, 0);
});

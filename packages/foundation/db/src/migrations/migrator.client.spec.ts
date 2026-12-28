import type { Client } from 'pg';
import { expect, test } from 'vitest';

import { must } from '../../test/fixtures/must.js';
import {
  spyOnConnect,
  spyOnEnd,
  spyOnFailingQuery,
} from '../../test/fixtures/pg-calls.js';
import { allOf, serverRefusal } from '../../test/fixtures/server-refusal.js';
import { MigratorClient } from './migrator.client.js';

const URL = 'postgresql://game_migrate:x@127.0.0.1:1/game';
const SETTINGS = {
  connectionTimeoutMillis: 5000,
  statement_timeout: 60_000,
  idle_in_transaction_session_timeout: 60_000,
  query_timeout: 61_000,
};

/** pg's connection calls, answered without a server; `seen` is each client that connected. */
function setup({
  connect = () => Promise.resolve(),
  end = () => Promise.resolve(),
  settings = SETTINGS,
} = {}) {
  const seen: Client[] = [];
  spyOnConnect(function (this: Client) {
    seen.push(this);
    return connect();
  });
  return {
    MigratorClient: new MigratorClient(settings),
    seen,
    end: spyOnEnd(end),
  };
}

test('DB-41 the run works on a connection of its own, which ends only after the work', async () => {
  const { MigratorClient: migrator, seen, end } = setup();
  const worked: { connection: Client; ended: number }[] = [];

  await migrator.onDedicatedConnection(URL, (connection) => {
    worked.push({ connection, ended: end.mock.calls.length });
    return Promise.resolve();
  });

  expect(worked).toHaveLength(1);
  expect(worked[0]?.connection).toBe(seen[0]);
  expect(worked[0]?.ended).toBe(0);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-41 DB-70 the connection goes to the target, bounded in connecting, statements, idle time and waiting for an answer', async () => {
  const { seen } = setup();

  await new MigratorClient().onDedicatedConnection(URL, () =>
    Promise.resolve(),
  );

  const client: object = must(seen[0]);
  expect(Reflect.get(client, 'connectionParameters')).toMatchObject({
    database: 'game',
    statement_timeout: 60_000,
    idle_in_transaction_session_timeout: 60_000,
    query_timeout: 61_000,
  });
  expect(Reflect.get(client, '_connectionTimeoutMillis')).toBe(5000);
});

test('DB-30 work that fails still ends the connection, and its failure is kept', async () => {
  const failure = new Error('work failed');
  const { MigratorClient: migrator, end } = setup({
    end: () => Promise.reject(new Error('end failed')),
  });

  const run = migrator.onDedicatedConnection(URL, () =>
    Promise.reject(failure),
  );

  await expect(run).rejects.toBe(failure);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-30 a connection that fails to end does not fail work that succeeded', async () => {
  const { MigratorClient: migrator } = setup({
    end: () => Promise.reject(new Error('end failed')),
  });

  const run = migrator.onDedicatedConnection(URL, () => Promise.resolve());

  await expect(run).resolves.toBeUndefined();
});

test('DB-79 a connection whose end is never answered is cut, and the outcome stands', async () => {
  const { MigratorClient: migrator, seen } = setup({
    end: () => new Promise<void>(() => undefined),
    settings: { ...SETTINGS, connectionTimeoutMillis: 20 },
  });

  const outcome = await Promise.race([
    migrator
      .onDedicatedConnection(URL, () => Promise.resolve())
      .then(() => 'settled'),
    new Promise((resolve) => setTimeout(resolve, 200, 'still waiting')),
  ]);

  expect(outcome).toBe('settled');
  expect(must(seen[0]).connection.stream.destroyed).toBe(true);
});

test('DB-20 a connection that cannot be made rejects without running the work', async () => {
  const failure = new Error('refused');
  const { MigratorClient: migrator, end } = setup({
    connect: () => Promise.reject(failure),
  });
  const worked: Client[] = [];

  const run = migrator.onDedicatedConnection(URL, (connection) => {
    worked.push(connection);
    return Promise.resolve();
  });

  await expect(run).rejects.toBe(failure);
  expect(worked).toStrictEqual([]);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-30 a connection error between queries does not crash the process', async () => {
  const { MigratorClient: migrator } = setup();

  const run = migrator.onDedicatedConnection(URL, (connection) => {
    connection.emit('error', new Error('socket closed'));
    return Promise.resolve();
  });

  await expect(run).resolves.toBeUndefined();
});

test.each([
  ['raised by a migration itself', 'P0001', 'invalid input: "2 rows"'],
  ['of the server', '23505', 'database error 23505'],
])(
  'DB-67 DB-82 a refusal %s keeps the message only where the migration wrote it, and never the detail',
  async (_, code, message) => {
    const { MigratorClient: migrator } = setup();
    spyOnFailingQuery(serverRefusal('2 rows', code));

    const run = migrator.onDedicatedConnection(URL, async (connection) => {
      await connection.query(`
        SELECT
          1
      `);
    });

    const failure: unknown = await run.then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toHaveProperty('message', expect.stringContaining(message));
    expect(allOf(failure)).not.toContain('Failing row');
  },
);

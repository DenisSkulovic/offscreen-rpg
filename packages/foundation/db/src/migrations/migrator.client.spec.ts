import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Client } from 'pg';

import { must } from '../../test/fixtures/must.js';
import { spyOnConnect, spyOnEnd } from '../../test/fixtures/pg-calls.js';

import { MigratorClient } from './migrator.client.js';

const migrator = new MigratorClient();
const URL = 'postgresql://game_migrate:x@127.0.0.1:1/game';

/** pg's connection calls, answered without a server; `seen` is each client that connected. */
function server(connect: () => Promise<void>) {
  const seen: Client[] = [];
  spyOnConnect(function (this: Client) {
    seen.push(this);
    return connect();
  });
  return { seen, end: spyOnEnd() };
}

test('DB-41 the run has its own connection to the target, bounded in connecting, statements and idle time', async () => {
  const { seen, end } = server(() => Promise.resolve());
  const worked: Client[] = [];
  await migrator.onDedicatedConnection(URL, (connection) => {
    worked.push(connection);
    assert.equal(end.mock.calls.length, 0);
    return Promise.resolve();
  });
  assert.equal(worked.length, 1);
  assert.equal(worked[0], seen[0]);
  assert.equal(end.mock.calls.length, 1);
  const client: object = must(seen[0]);
  const settings: unknown = Reflect.get(client, 'connectionParameters');
  assert.ok(typeof settings === 'object' && settings !== null);
  assert.equal(Reflect.get(settings, 'database'), 'game');
  assert.equal(Reflect.get(settings, 'statement_timeout'), 60_000);
  assert.equal(
    Reflect.get(settings, 'idle_in_transaction_session_timeout'),
    60_000,
  );
  assert.equal(Reflect.get(client, '_connectionTimeoutMillis'), 5000);
});

test('DB-30 the connection is ended however the work settles, and its failure is kept', async () => {
  const failure = new Error('work failed');
  const { end } = server(() => Promise.resolve());
  end.mockImplementation((): unknown =>
    Promise.reject(new Error('end failed')),
  );
  await assert.rejects(
    migrator.onDedicatedConnection(URL, () => Promise.reject(failure)),
    failure,
  );
  assert.equal(end.mock.calls.length, 1);
  await migrator.onDedicatedConnection(URL, () => Promise.resolve());
});

test('DB-20 a connection that cannot be made rejects without running the work', async () => {
  const failure = new Error('refused');
  const { end } = server(() => Promise.reject(failure));
  let ran = false;
  await assert.rejects(
    migrator.onDedicatedConnection(URL, () => {
      ran = true;
      return Promise.resolve();
    }),
    failure,
  );
  assert.equal(ran, false);
  assert.equal(end.mock.calls.length, 1);
});

test('DB-30 a connection error between queries does not crash the process', async () => {
  server(() => Promise.resolve());
  await migrator.onDedicatedConnection(URL, (connection) => {
    connection.emit('error', new Error('socket closed'));
    return Promise.resolve();
  });
});

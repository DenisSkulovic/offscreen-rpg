import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../../src/database';
import { readDatabaseConfig } from '../../src/config';

// Port 1 refuses connections at once: nothing here reaches a database.
const config = readDatabaseConfig({
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
  DB_CONNECT_TIMEOUT_MS: '500',
});

test('DB-3 DB-9 creating a database opens no connection and exposes the pool counts', async () => {
  const database = createDatabase(config, () => {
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

test('DB-6 DB-39 an unreachable database fails the check within the connect bound', async () => {
  const database = createDatabase(config, () => {
    void 0;
  });
  const started = Date.now();
  await assert.rejects(database.checkConnection());
  assert.ok(Date.now() - started < 2000);
  await database.close();
});

test('DB-8 close is idempotent and the pool refuses work after close', async () => {
  const database = createDatabase(config, () => {
    void 0;
  });
  const first = database.close();
  assert.equal(database.close(), first);
  await first;
  await assert.rejects(database.checkConnection());
});

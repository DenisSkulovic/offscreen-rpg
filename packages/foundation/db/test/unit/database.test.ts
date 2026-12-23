import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../../src/connection/database.module';
import { readDatabaseConfig } from '../../src/connection/database-config.rules';

// Port 1 refuses connections at once: nothing here reaches a database.
const config = readDatabaseConfig({
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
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

test('DB-8 close is idempotent and the pool refuses work after close', async () => {
  const database = createDatabase(config, () => {
    void 0;
  });
  const first = database.close();
  assert.equal(database.close(), first);
  await first;
  await assert.rejects(database.checkConnection());
});

test('DB-3 the operations are properties of the database, so a copy of it keeps them', async () => {
  const database = createDatabase(config, () => {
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

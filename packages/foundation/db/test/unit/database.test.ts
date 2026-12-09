import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDatabase } from '../../src/database';
import { readDatabaseConfig } from '../../src/config';

const config = readDatabaseConfig({
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
});

test('the pool is lazy: creating the database opens no connection', async () => {
  const database = createDatabase(config, () => {});
  await database.close();
});

test('close is idempotent and returns the same promise', async () => {
  const database = createDatabase(config, () => {});
  const first = database.close();
  assert.equal(database.close(), first);
  await first;
});

test('an unreachable database fails readiness without hanging or leaking the URL', async () => {
  const database = createDatabase(
    { ...config, connectionTimeoutMillis: 500 },
    () => {},
  );
  await assert.rejects(database.checkConnection(), (error: Error) => {
    assert.doesNotMatch(error.message, /u:p@/);
    return true;
  });
  await database.close();
});

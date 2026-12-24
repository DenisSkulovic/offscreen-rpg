import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as root from '@offscreen/db';
import * as migrate from '@offscreen/db/migrate';
import * as testing from '@offscreen/db/testing';
import * as testDatabase from '@offscreen/db/test-database';

// The built package, as a consumer resolves it.
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();

test('DB-45 the root exposes exactly the two runtime names', () => {
  assert.deepEqual(exportsOf(root), ['createDatabase', 'readDatabaseConfig']);
});

test('DB-45 ./migrate exposes exactly the service factory and its two errors', () => {
  assert.deepEqual(exportsOf(migrate), [
    'MigrationRefusedError',
    'MigrationUnconfirmedError',
    'createMigrationService',
  ]);
});

test('DB-45 ./testing exposes exactly the database stub and its stored rows', () => {
  assert.deepEqual(exportsOf(testing), [
    'scriptedDatabase',
    'storedRow',
    'storedRows',
  ]);
});

test('DB-45 ./test-database exposes exactly the test database', () => {
  assert.deepEqual(exportsOf(testDatabase), ['createTestDatabase']);
});

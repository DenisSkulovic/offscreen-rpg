import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as root from '@offscreen/db';
import * as migrate from '@offscreen/db/migrate';
import * as testing from '@offscreen/db/testing';
import * as testDatabase from '@offscreen/db/test-database';

// The built package, as a consumer resolves it.

test('DB-45 the root exposes exactly the two runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'createDatabase',
    'readDatabaseConfig',
  ]);
});

test('DB-45 ./migrate exposes exactly the service factory and its two errors', () => {
  assert.deepEqual(Object.keys(migrate).sort(), [
    'MigrationRefusedError',
    'MigrationUnconfirmedError',
    'createMigrationService',
  ]);
});

test('DB-45 ./testing exposes exactly the database stub and its stored rows', () => {
  assert.deepEqual(Object.keys(testing).sort(), [
    'scriptedDatabase',
    'storedRow',
    'storedRows',
  ]);
});

test('DB-45 ./test-database exposes exactly the test database', () => {
  assert.deepEqual(Object.keys(testDatabase).sort(), ['createTestDatabase']);
});

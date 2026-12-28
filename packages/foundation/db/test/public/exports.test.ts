import * as root from '@offscreen/db';
import * as migrate from '@offscreen/db/migrate';
import * as testDatabase from '@offscreen/db/test-database';
import * as testing from '@offscreen/db/testing';
import { expect, test } from 'vitest';

// The built package, as a consumer resolves it.

test('DB-45 the root exposes exactly the three runtime names', () => {
  expect(Object.keys(root).sort()).toStrictEqual([
    'createDatabase',
    'readDatabaseConfig',
    'readDatabaseFailure',
  ]);
});

test('DB-45 ./migrate exposes exactly the service factory and its two errors', () => {
  expect(Object.keys(migrate).sort()).toStrictEqual([
    'MigrationRefusedError',
    'MigrationUnconfirmedError',
    'createMigrationService',
  ]);
});

test('DB-84 ./testing exposes exactly the database stub and its stored rows', () => {
  expect(Object.keys(testing).sort()).toStrictEqual([
    'scriptedDatabase',
    'storedRow',
    'storedRows',
  ]);
});

test('DB-84 ./test-database exposes exactly the test database', () => {
  expect(Object.keys(testDatabase).sort()).toStrictEqual([
    'createTestDatabase',
  ]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import root from '@offscreen/db';
import migrate from '@offscreen/db/migrate';
import testing from '@offscreen/db/testing';

// Post-build check of the public surface through the package's own export map. The package
// is CommonJS, so each default import is the whole module.

test('DB-45 the root exposes exactly the two runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'createDatabase',
    'readDatabaseConfig',
  ]);
});

test('DB-45 ./migrate exposes exactly the runner and its two errors', () => {
  assert.deepEqual(Object.keys(migrate).sort(), [
    'MigrationRefusedError',
    'MigrationUnconfirmedError',
    'applyMigrations',
  ]);
});

test('DB-45 ./testing exposes exactly the database stub and its stored rows', () => {
  assert.deepEqual(Object.keys(testing).sort(), [
    'scriptedDatabase',
    'storedRow',
    'storedRows',
    'storedTable',
  ]);
});

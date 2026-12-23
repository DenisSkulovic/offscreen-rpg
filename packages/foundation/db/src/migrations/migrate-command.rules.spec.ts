import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  describeMigrationFailure,
  readMigrationTarget,
} from './migrate-command.rules.js';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';

const env = {
  DATABASE_URL: 'postgresql://game_migrate:supersecret@127.0.0.1:1/game',
  DB_MIGRATE_EXPECTED_DATABASE: 'game',
  DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
};

test('DB-31 the three variables name the target', () => {
  assert.deepEqual(readMigrationTarget(env), {
    target: {
      connectionString: env.DATABASE_URL,
      expectedDatabase: 'game',
      expectedRole: 'game_migrate',
    },
  });
});

test('DB-31 each variable that is unset or empty refuses the command and is named', () => {
  for (const name of [
    'DATABASE_URL',
    'DB_MIGRATE_EXPECTED_DATABASE',
    'DB_MIGRATE_EXPECTED_ROLE',
  ]) {
    for (const value of [undefined, '']) {
      assert.deepEqual(readMigrationTarget({ ...env, [name]: value }), {
        refused: {
          applied: false,
          line: `Migration not started: ${name} not set.`,
        },
      });
    }
  }
});

test('DB-31 several missing variables are named together', () => {
  assert.deepEqual(readMigrationTarget({ DATABASE_URL: env.DATABASE_URL }), {
    refused: {
      applied: false,
      line: 'Migration not started: DB_MIGRATE_EXPECTED_DATABASE, DB_MIGRATE_EXPECTED_ROLE not set.',
    },
  });
});

test('DB-32 a refusal at a history entry is described with the entry', () => {
  assert.equal(
    describeMigrationFailure(new MigrationRefusedError('ledger-mismatch', 0)),
    'Migration refused: ledger-mismatch at history entry 0. Nothing was changed.',
  );
});

test('DB-30 DB-32 an unconfirmed run keeps its cause and is described without it', () => {
  const cause = new Error('connection to postgresql://u:secret@host/db lost');
  const error = new MigrationUnconfirmedError(cause);
  assert.equal(error.name, 'MigrationUnconfirmedError');
  assert.equal(error.cause, cause);
  const line = describeMigrationFailure(error);
  assert.match(line, /read the migration ledger before running again/);
  assert.doesNotMatch(line, /secret|postgresql|host/);
});

test('DB-32 a refusal is described by its reason and a driver failure by a fixed line', () => {
  assert.equal(
    describeMigrationFailure(new MigrationRefusedError('lock-busy')),
    'Migration refused: lock-busy. Nothing was changed.',
  );
  assert.equal(
    describeMigrationFailure(new Error('password for user x')),
    'Migration failed before applying anything: the database could not be reached or did not answer.',
  );
});

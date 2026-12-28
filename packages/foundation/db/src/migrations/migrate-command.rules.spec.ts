import { expect, test } from 'vitest';

import {
  describeMigrationFailure,
  readMigrationTarget,
} from './migrate-command.rules.js';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';

const ENV = {
  DATABASE_URL: 'postgresql://game_migrate:supersecret@127.0.0.1:1/game',
  DB_MIGRATE_EXPECTED_DATABASE: 'game',
  DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
};
const ABSENT = Object.keys(ENV).flatMap((name) =>
  [undefined, ''].map((value) => ({ name, value })),
);

/** A statement of a migration that the server refused, as the run reports it. */
function refusedStatement(code: string, message: string): Error {
  const refused = Object.assign(new Error(message), {
    code,
    severity: 'ERROR',
    constraint: 'story_title_unique',
    table: 'story',
  });
  return Object.assign(new Error('Failed query'), {
    query: 'ALTER TABLE story\n  ADD UNIQUE (title)',
    cause: refused,
  });
}

test('DB-31 the three variables name the target, and the argument the folder', () => {
  const read = readMigrationTarget(ENV, 'history');

  expect(read).toStrictEqual({
    target: {
      connectionString: ENV.DATABASE_URL,
      expectedDatabase: 'game',
      expectedRole: 'game_migrate',
    },
    folder: 'history',
  });
});

test.each(ABSENT)(
  'DB-31 a $name of "$value" refuses the command and is named',
  ({ name, value }) => {
    const read = readMigrationTarget({ ...ENV, [name]: value }, 'history');

    expect(read).toStrictEqual({
      refused: {
        succeeded: false,
        line: `Migration not started: ${name} not set.`,
      },
    });
  },
);

test('DB-31 several missing variables are named together', () => {
  const read = readMigrationTarget(
    { DATABASE_URL: ENV.DATABASE_URL },
    'history',
  );

  expect(read).toStrictEqual({
    refused: {
      succeeded: false,
      line: 'Migration not started: DB_MIGRATE_EXPECTED_DATABASE, DB_MIGRATE_EXPECTED_ROLE not set.',
    },
  });
});

test('DB-32 a refusal at a history entry is described with the entry', () => {
  const refusal = new MigrationRefusedError('ledger-mismatch', 0);

  const line = describeMigrationFailure(refusal);

  expect(line).toBe(
    'Migration refused: ledger-mismatch at history entry 0. Nothing was changed.',
  );
});

test('DB-30 an unconfirmed run keeps its cause', () => {
  const cause = new Error('connection to postgresql://u:secret@host/db lost');

  const error = new MigrationUnconfirmedError(cause);

  expect(error.name).toBe('MigrationUnconfirmedError');
  expect(error.cause).toBe(cause);
});

test('DB-30 DB-32 an unconfirmed run is described without its cause', () => {
  const cause = new Error('connection to postgresql://u:secret@host/db lost');

  const line = describeMigrationFailure(new MigrationUnconfirmedError(cause));

  expect(line).toMatch(/read the migration ledger before running again/);
  expect(line).not.toMatch(/secret|postgresql|host/);
});

test('DB-32 a refusal is described by its reason', () => {
  const refusal = new MigrationRefusedError('lock-busy');

  const line = describeMigrationFailure(refusal);

  expect(line).toBe('Migration refused: lock-busy. Nothing was changed.');
});

test('DB-32 a driver failure is described by a fixed line', () => {
  const failure = new Error('password for user x');

  const line = describeMigrationFailure(failure);

  expect(line).toBe(
    'Migration failed before applying anything: the database could not be reached, did not answer or refused a check.',
  );
});

test('DB-82 a refused statement is described with the code, the constraint, the table and the statement, on one line', () => {
  const cause = refusedStatement('23505', 'database error 23505');

  const line = describeMigrationFailure(new MigrationUnconfirmedError(cause));

  expect(line).toBe(
    'Migration outcome unconfirmed: read the migration ledger before running again. The server refused: code 23505, constraint story_title_unique, table story, statement: ALTER TABLE story ADD UNIQUE (title)',
  );
});

test('DB-82 what a migration raised itself is printed', () => {
  const cause = refusedStatement('P0001', '2 stories have no title');

  const line = describeMigrationFailure(new MigrationUnconfirmedError(cause));

  expect(line).toContain('code P0001');
  expect(line).toContain('raised: 2 stories have no title');
});

test('DB-82 a refusal before applying adds the code of the server', () => {
  const failure = Object.assign(new Error('database error 42501'), {
    code: '42501',
    severity: 'ERROR',
  });

  const line = describeMigrationFailure(failure);

  expect(line).toMatch(
    /^Migration failed before applying anything: .*code 42501$/,
  );
});

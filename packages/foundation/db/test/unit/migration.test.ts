import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { must } from '../fixtures/must';
import { readJournal } from '../fixtures/journal';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import {
  applyMigrations,
  MigrationRefusedError,
} from '../../src/migrations/migrate';
import { assertLedgerPrefix } from '../../src/migrations/history';
import { runMigrateCommand } from '../../src/migrations/command';
import {
  describeMigrationFailure,
  MigrationUnconfirmedError,
} from '../../src/migrations/errors';

// Port 1 refuses connections at once: a run that tried to connect would fail with a
// connection error, not a refusal.
const target = {
  connectionString: 'postgresql://game_migrate:supersecret@127.0.0.1:1/game',
  expectedDatabase: 'game',
  expectedRole: 'game_migrate',
};
const FIXTURE = resolve(__dirname, '../../../test/fixtures/migrations');

function refusal(reason: string, entry?: number) {
  return (error: unknown) => {
    assert.ok(error instanceof MigrationRefusedError);
    assert.equal(error.reason, reason);
    assert.equal(error.entry, entry);
    return true;
  };
}

/** The fixture history with one more entry, whose timestamp is `when`. */
function secondEntry(t: TestContext, when: number): void {
  const journal = readJournal(join(FIXTURE, 'meta/_journal.json'));
  journal.entries.push({
    idx: 1,
    version: '7',
    when,
    tag: '0001_second',
    breakpoints: true,
  });
  editFiles(t, FIXTURE, {
    'meta/_journal.json': JSON.stringify(journal),
    '0001_second.sql': 'SELECT 1;\n',
  });
}

test('DB-20 DB-22 a URL that is not PostgreSQL is refused before connecting', async () => {
  for (const connectionString of [
    'mysql://game_migrate:x@h/game',
    'not a url',
  ]) {
    await assert.rejects(
      applyMigrations({ ...target, connectionString }, FIXTURE),
      refusal('url'),
    );
  }
});

test('DB-20 DB-22 a URL parameter that could change the role, schema or bounds is refused before connecting', async () => {
  for (const parameter of [
    'options=-c%20role%3Dpostgres',
    'role=postgres',
    'statement_timeout=0',
  ]) {
    await assert.rejects(
      applyMigrations(
        {
          ...target,
          connectionString: `${target.connectionString}?${parameter}`,
        },
        FIXTURE,
      ),
      refusal('url-option'),
    );
  }
});

test('DB-20 DB-21 an unreadable history is refused before connecting', async () => {
  await assert.rejects(
    applyMigrations(target, '/no-such-history'),
    refusal('history'),
  );
});

test('DB-21 a history whose timestamps do not strictly increase is refused before connecting', async (t) => {
  for (const when of [1, 0]) {
    await t.test(`second timestamp ${String(when)}`, async (edited) => {
      secondEntry(edited, when);
      await assert.rejects(
        applyMigrations(target, FIXTURE),
        refusal('history', 1),
      );
    });
  }
});

// Implementation test of the ledger comparison; DB-26 itself is proved against PostgreSQL.
test('the ledger must be an exact prefix of the history', (t) => {
  secondEntry(t, 2);
  const history = readMigrationFiles({ migrationsFolder: FIXTURE });
  const rows = history.map((m) => ({
    hash: m.hash,
    created_at: String(m.folderMillis),
  }));
  assertLedgerPrefix(history, []);
  assertLedgerPrefix(history, rows.slice(0, 1));
  assertLedgerPrefix(history, rows);
  assert.throws(
    () => {
      assertLedgerPrefix(history, [...rows, must(rows[0])]);
    },
    refusal('ledger-mismatch', 2),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [{ ...must(rows[0]), hash: 'x' }]);
    },
    refusal('ledger-mismatch', 0),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [
        must(rows[0]),
        { ...must(rows[1]), created_at: null },
      ]);
    },
    refusal('ledger-mismatch', 1),
  );
  assert.throws(
    () => {
      assertLedgerPrefix(history, [must(rows[1])]);
    },
    refusal('ledger-mismatch', 0),
  );
});

const env = {
  DATABASE_URL: target.connectionString,
  DB_MIGRATE_EXPECTED_DATABASE: target.expectedDatabase,
  DB_MIGRATE_EXPECTED_ROLE: target.expectedRole,
};

test('DB-31 the command applies the history to the target its three variables name', async () => {
  const targets: unknown[] = [];
  const run = await runMigrateCommand(env, (asked) => {
    targets.push(asked);
    return Promise.resolve();
  });
  assert.deepEqual(targets, [target]);
  assert.deepEqual(run, {
    applied: true,
    line: 'Database migrations applied.',
  });
});

test('DB-31 a missing variable fails the command before connecting and is named', async () => {
  const run = await runMigrateCommand(
    { DATABASE_URL: target.connectionString },
    () => assert.fail('nothing is applied'),
  );
  assert.deepEqual(run, {
    applied: false,
    line: 'Migration not started: DB_MIGRATE_EXPECTED_DATABASE, DB_MIGRATE_EXPECTED_ROLE not set.',
  });
});

test('DB-31 DB-32 a failed command says so in one line that carries no URL, credential or driver message', async () => {
  const unreachable = await runMigrateCommand(env, () =>
    Promise.reject(
      new Error('connect ECONNREFUSED 127.0.0.1:1 for game_migrate'),
    ),
  );
  assert.deepEqual(unreachable, {
    applied: false,
    line: 'Migration failed before applying anything: the database could not be reached or did not answer.',
  });
  const refused = await runMigrateCommand(
    { ...env, DATABASE_URL: `${target.connectionString}?options=x` },
    (asked) => applyMigrations(asked, FIXTURE),
  );
  assert.deepEqual(refused, {
    applied: false,
    line: 'Migration refused: url-option. Nothing was changed.',
  });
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
  const line = describeMigrationFailure(new Error('password for user x'));
  assert.doesNotMatch(line, /password|user x/);
});

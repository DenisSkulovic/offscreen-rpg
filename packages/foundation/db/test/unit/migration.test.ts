import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { Client } from 'pg';
import { must } from '../fixtures/must';
import { readJournal } from '../fixtures/journal';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { createMigrationService } from '../../src/migrations/migration.module';
import { assertLedgerPrefix } from '../../src/migrations/migration.rules';
import { scriptedDatabase, type ExpectedStatement } from '../../src/testing';
import { describeMigrationFailure } from '../../src/migrations/migrate-command.rules';
import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from '../../src/migrations/migration.errors';

// Port 1 refuses connections at once: a run that tried to connect would fail with a
// connection error, not a refusal.
const target = {
  connectionString: 'postgresql://game_migrate:supersecret@127.0.0.1:1/game',
  expectedDatabase: 'game',
  expectedRole: 'game_migrate',
};
const FIXTURE = resolve(__dirname, '../../../test/fixtures/migrations');
const migrations = createMigrationService();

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
      migrations.applyMigrations({ ...target, connectionString }, FIXTURE),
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
      migrations.applyMigrations(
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
    migrations.applyMigrations(target, '/no-such-history'),
    refusal('history'),
  );
});

test('DB-21 a history whose timestamps do not strictly increase is refused before connecting', async (t) => {
  for (const when of [1, 0]) {
    await t.test(`second timestamp ${String(when)}`, async (edited) => {
      secondEntry(edited, when);
      await assert.rejects(
        migrations.applyMigrations(target, FIXTURE),
        refusal('history', 1),
      );
    });
  }
});

const recorded = () =>
  readMigrationFiles({ migrationsFolder: FIXTURE }).map((entry) => ({
    hash: entry.hash,
    created_at: String(entry.folderMillis),
  }));
const LEDGER = 'FROM drizzle.__drizzle_migrations';
const identity = (changed: object = {}): ExpectedStatement => ({
  statement: 'SELECT session_user',
  answer: [
    {
      session_user: target.expectedRole,
      current_user: target.expectedRole,
      db: target.expectedDatabase,
      recovery: false,
      ...changed,
    },
  ],
});
const answered = (
  statement: string,
  ...rows: Readonly<Record<string, unknown>>[]
): ExpectedStatement => ({ statement, answer: rows });
/** What a server answers when nothing is wrong, in the order the run asks. */
const ACCEPTED = [
  answered('pg_has_role'),
  answered("set_config('search_path'"),
  answered('pg_try_advisory_lock', { acquired: true }),
  answered("set_config('lock_timeout'"),
  answered('nspowner'),
  answered('to_regclass', { ledger: 'drizzle.__drizzle_migrations' }),
];

/** A run against a server that answers only these statements, and closes when it ends. */
async function applied(
  t: TestContext,
  expected: readonly ExpectedStatement[],
): Promise<readonly { readonly text: string }[]> {
  const { db, statements } = scriptedDatabase(expected);
  const server = await db.$client.connect();
  t.mock.method(Client.prototype, 'connect', () => Promise.resolve());
  t.mock.method(Client.prototype, 'query', server.query.bind(server));
  const end = t.mock.method(Client.prototype, 'end', () => Promise.resolve());
  try {
    await migrations.applyMigrations(target, FIXTURE);
  } finally {
    assert.equal(end.mock.callCount(), 1);
  }
  return statements;
}

for (const [statement, changed] of [
  ['DB-23 another session user', { session_user: 'postgres' }],
  ['DB-23 another current user', { current_user: 'game_runtime' }],
  ['DB-23 another database', { db: 'other' }],
  ['DB-44 a server in recovery', { recovery: true }],
] as const) {
  test(`${statement} is refused, and nothing else is asked`, async (t) => {
    await assert.rejects(applied(t, [identity(changed)]), refusal('identity'));
  });
}

test('DB-24 a role with a privilege beyond its own is refused', async (t) => {
  await assert.rejects(
    applied(t, [identity(), answered('pg_has_role', { found: 1 })]),
    refusal('privileged-role'),
  );
});

test('DB-25 a held migration lock refuses the run at once', async (t) => {
  await assert.rejects(
    applied(t, [
      identity(),
      ...ACCEPTED.slice(0, 2),
      answered('pg_try_advisory_lock', { acquired: false }),
    ]),
    refusal('lock-busy'),
  );
});

test('DB-28 a foreign owner or an invalid index is refused before the ledger is read', async (t) => {
  await assert.rejects(
    applied(t, [
      identity(),
      ...ACCEPTED.slice(0, 4),
      answered('nspowner', { found: 1 }),
    ]),
    refusal('ownership'),
  );
});

test('DB-26 a ledger that is not a prefix of the history is refused', async (t) => {
  await assert.rejects(
    applied(t, [
      identity(),
      ...ACCEPTED,
      answered(LEDGER, { ...must(recorded()[0]), hash: 'other' }),
    ]),
    refusal('ledger-mismatch', 0),
  );
});

test('DB-27 relations without a ledger are refused', async (t) => {
  await assert.rejects(
    applied(t, [
      identity(),
      ...ACCEPTED.slice(0, 5),
      answered('to_regclass', { ledger: null }),
      answered('LIMIT 1', { found: 1 }),
    ]),
    refusal('occupied-without-ledger'),
  );
});

/** What a run asks an empty database until it applies its first migration. */
const empty = () => [
  identity(),
  ...ACCEPTED.slice(0, 5),
  { ...answered('to_regclass', { ledger: null }), times: 1 },
  answered('LIMIT 1'),
  answered('CREATE SCHEMA IF NOT EXISTS'),
  answered('CREATE TABLE IF NOT EXISTS'),
  answered('order by created_at desc limit 1'),
];

test('DB-29 an empty database takes the whole history, which its ledger then records', async (t) => {
  const statements = await applied(t, [
    ...empty(),
    { statement: 'insert into "drizzle"' },
    { statement: /fixture/i },
    answered('to_regclass', { ledger: 'drizzle.__drizzle_migrations' }),
    answered(LEDGER, ...recorded()),
  ]);
  const texts = statements.map(({ text }) => text.toLowerCase());
  assert.ok(
    texts.findIndex((text) => text.startsWith('begin')) <
      texts.findIndex((text) => text.startsWith('commit')),
  );
});

test('DB-30 a failure once applying began is unconfirmed, whatever the server said', async (t) => {
  await assert.rejects(
    applied(t, [
      ...empty(),
      { statement: /fixture/i, answer: new Error('connection lost') },
    ]),
    MigrationUnconfirmedError,
  );
});

test('DB-30 a ledger shorter than the history after the run is unconfirmed', async (t) => {
  await assert.rejects(
    applied(t, [
      ...empty(),
      { statement: 'insert into "drizzle"' },
      { statement: /fixture/i },
      answered('to_regclass', { ledger: null }),
    ]),
    MigrationUnconfirmedError,
  );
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

test('DB-31 the command applies the history to the target its three variables name', async (t) => {
  const service = createMigrationService();
  const apply = t.mock.method(service, 'applyMigrations', () =>
    Promise.resolve(),
  );
  const run = await service.migrateFromEnvironment(env, FIXTURE);
  assert.deepEqual(
    apply.mock.calls.map((call) => call.arguments),
    [[target, FIXTURE]],
  );
  assert.deepEqual(run, {
    applied: true,
    line: 'Database migrations applied.',
  });
});

test('DB-31 a missing variable fails the command before connecting and is named', async (t) => {
  const service = createMigrationService();
  t.mock.method(service, 'applyMigrations', () =>
    assert.fail('nothing is applied'),
  );
  const run = await service.migrateFromEnvironment(
    { DATABASE_URL: target.connectionString },
    FIXTURE,
  );
  assert.deepEqual(run, {
    applied: false,
    line: 'Migration not started: DB_MIGRATE_EXPECTED_DATABASE, DB_MIGRATE_EXPECTED_ROLE not set.',
  });
});

test('DB-31 DB-32 a failed command says so in one line that carries no URL, credential or driver message', async (t) => {
  const service = createMigrationService();
  t.mock.method(service, 'applyMigrations', () =>
    Promise.reject(
      new Error('connect ECONNREFUSED 127.0.0.1:1 for game_migrate'),
    ),
  );
  assert.deepEqual(await service.migrateFromEnvironment(env, FIXTURE), {
    applied: false,
    line: 'Migration failed before applying anything: the database could not be reached or did not answer.',
  });
  const refused = await migrations.migrateFromEnvironment(
    { ...env, DATABASE_URL: `${target.connectionString}?options=x` },
    FIXTURE,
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

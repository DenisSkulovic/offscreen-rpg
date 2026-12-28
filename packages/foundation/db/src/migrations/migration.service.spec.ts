import { expect, test, vi } from 'vitest';

import {
  ACCEPTED,
  FIXTURE,
  LEDGER,
  TARGET,
  aheadDatabase,
  answered,
  currentDatabase,
  emptyDatabase,
  identity,
  makeStepsReached,
  recorded,
} from '../../test/fixtures/migration-server.js';
import { must } from '../../test/fixtures/must.js';
import { scriptedTarget } from '../../test/fixtures/migration-target.js';
import { refusal } from '../../test/fixtures/refusal.js';
import type { ExpectedStatement } from '../testing/index.js';
import { MigrationUnconfirmedError } from './migration.errors.js';
import { createMigrationService } from './migration.module.js';
import { MigrationService } from './migration.service.js';
import { MigratorClient } from './migrator.client.js';
import { TargetDatabaseRepository } from './target-database.repository.js';

const ENV = {
  DATABASE_URL: TARGET.connectionString,
  DB_MIGRATE_EXPECTED_DATABASE: TARGET.expectedDatabase,
  DB_MIGRATE_EXPECTED_ROLE: TARGET.expectedRole,
};

/** The service over a target that answers only `expected`. */
async function setup(
  expected: readonly ExpectedStatement[] = [],
  reach = () => Promise.resolve(),
  migrator = new MigratorClient(),
) {
  const target = new TargetDatabaseRepository();
  return {
    MigrationService: new MigrationService(migrator, target),
    ...(await scriptedTarget(expected, reach)),
  };
}

test.each([{ url: 'mysql://game_migrate:x@h/game' }, { url: 'not a url' }])(
  'DB-20 DB-22 the URL $url is not PostgreSQL and is refused before connecting',
  async ({ url }) => {
    const { MigrationService: migrations, connect } = await setup();

    const run = migrations.applyMigrations(
      { ...TARGET, connectionString: url },
      FIXTURE,
    );

    await expect(run).rejects.toThrow(refusal('url'));
    expect(connect.mock.calls).toStrictEqual([]);
  },
);

test.each([
  { parameter: 'options=-c%20role%3Dpostgres' },
  { parameter: 'role=postgres' },
  { parameter: 'statement_timeout=0' },
])(
  'DB-20 DB-22 the URL parameter $parameter could change the role, schema or bounds and is refused before connecting',
  async ({ parameter }) => {
    const { MigrationService: migrations, connect } = await setup();

    const run = migrations.applyMigrations(
      {
        ...TARGET,
        connectionString: `${TARGET.connectionString}?${parameter}`,
      },
      FIXTURE,
    );

    await expect(run).rejects.toThrow(refusal('url-option'));
    expect(connect.mock.calls).toStrictEqual([]);
  },
);

test('DB-20 DB-21 a folder that cannot be read is refused before connecting, as the folder', async () => {
  const { MigrationService: migrations, connect } = await setup();

  const run = migrations.applyMigrations(TARGET, '/no-such-history');

  await expect(run).rejects.toThrow(refusal('folder'));
  expect(connect.mock.calls).toStrictEqual([]);
});

test.each([{ when: 1 }, { when: 0 }])(
  'DB-21 a second timestamp of $when does not increase and is refused before connecting',
  async ({ when }) => {
    const migrator = new MigratorClient();
    const first = must(migrator.readHistory(FIXTURE)[0]);
    vi.spyOn(migrator, 'readHistory').mockReturnValue([
      first,
      { ...first, folderMillis: when },
    ]);
    const { MigrationService: migrations, connect } = await setup(
      [],
      undefined,
      migrator,
    );

    const run = migrations.applyMigrations(TARGET, FIXTURE);

    await expect(run).rejects.toThrow(refusal('history', 1));
    expect(connect.mock.calls).toStrictEqual([]);
  },
);

test.each([
  { name: 'another session user', changed: { session_user: 'postgres' } },
  { name: 'another current user', changed: { current_user: 'game_runtime' } },
  { name: 'another database', changed: { db: 'other' } },
  { name: 'a server in recovery', changed: { recovery: true } },
])(
  'DB-23 DB-44 $name is refused, and nothing else is asked',
  async ({ changed }) => {
    const {
      MigrationService: migrations,
      statements,
      end,
    } = await setup([identity(changed)]);

    const run = migrations.applyMigrations(TARGET, FIXTURE);

    await expect(run).rejects.toThrow(refusal('identity'));
    expect(statements).toHaveLength(1);
    expect(end.mock.calls).toHaveLength(1);
  },
);

test('DB-24 a role with a privilege beyond its own is refused', async () => {
  const { MigrationService: migrations, end } = await setup([
    identity(),
    answered('pg_has_role', { found: 1 }),
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toThrow(refusal('privileged-role'));
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-25 a held migration lock refuses the run at once', async () => {
  const { MigrationService: migrations, end } = await setup([
    identity(),
    ...ACCEPTED.slice(0, 2),
    answered('pg_try_advisory_lock', { acquired: false }),
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toThrow(refusal('lock-busy'));
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-26 a ledger that is not a prefix of the history is refused', async () => {
  const { MigrationService: migrations, end } = await setup([
    identity(),
    ...ACCEPTED,
    answered(LEDGER, { ...must(recorded()[0]), hash: 'other' }),
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toThrow(refusal('ledger-mismatch', 0));
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-27 relations without a ledger are refused', async () => {
  const { MigrationService: migrations, end } = await setup([
    identity(),
    ...ACCEPTED.slice(0, 4),
    answered('to_regclass', { ledger: null }),
    answered('LIMIT 1', { found: 1 }),
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toThrow(refusal('occupied-without-ledger'));
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-29 a database whose ledger records the whole history is accepted and takes nothing more', async () => {
  const { statements, end } = await setup(currentDatabase());
  // As a consumer gets it, wired by the module.
  const migrations = createMigrationService();

  await migrations.applyMigrations(TARGET, FIXTURE);

  expect(
    statements.filter(({ text }) => /insert into|fixture/i.test(text)),
  ).toStrictEqual([]);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-29 a database that is ahead is accepted, nothing is written and the further entries are counted', async () => {
  const {
    MigrationService: migrations,
    statements,
    end,
  } = await setup(aheadDatabase());

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).resolves.toBe(1);
  expect(
    statements.filter(({ text }) =>
      /create (schema|table)|insert into|^begin/i.test(text),
    ),
  ).toStrictEqual([]);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-31 DB-32 on a database that is ahead the command succeeds and says so with the number of further entries', async () => {
  const { MigrationService: migrations } = await setup(aheadDatabase());

  const run = await migrations.migrateFromEnvironment(ENV, FIXTURE);

  expect(run).toStrictEqual({
    succeeded: true,
    line: 'The database is ahead of this version by 1 migration(s). Nothing was changed.',
  });
});

test('DB-29 DB-32 DB-38 an empty database takes the whole history, which its ledger then records, and no SQL is printed', async () => {
  const printed = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const {
    MigrationService: migrations,
    statements,
    end,
  } = await setup([
    ...emptyDatabase(),
    { statement: 'insert into "drizzle"' },
    { statement: /fixture/i },
    answered('to_regclass', { ledger: 'drizzle.__drizzle_migrations' }),
    answered(LEDGER, ...recorded()),
  ]);
  // Every check comes before the first write, and the ledger is read again after the commit.
  const order = [
    'session_user',
    'pg_has_role',
    "set_config('search_path'",
    'pg_try_advisory_lock',
    "set_config('lock_timeout'",
    'to_regclass',
    'limit',
    'create schema',
    'begin',
    'insert into "drizzle"."__drizzle_migrations"',
    'commit',
    'to_regclass',
    '__drizzle_migrations',
  ];

  await migrations.applyMigrations(TARGET, FIXTURE);

  const texts = statements.map(({ text }) => text.toLowerCase());
  expect(makeStepsReached(texts, order)).toStrictEqual(order);
  expect(printed.mock.calls).toStrictEqual([]);
  expect(end.mock.calls).toHaveLength(1);
});

test.each([
  {
    name: 'a failure once applying began, whatever the server said,',
    after: [{ statement: /fixture/i, answer: new Error('connection lost') }],
  },
  {
    name: 'a ledger shorter than the history after the run',
    after: [
      { statement: 'insert into "drizzle"' },
      { statement: /fixture/i },
      answered('to_regclass', { ledger: null }),
    ],
  },
])('DB-30 $name is unconfirmed', async ({ after }) => {
  const { MigrationService: migrations, end } = await setup([
    ...emptyDatabase(),
    ...after,
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toBeInstanceOf(MigrationUnconfirmedError);
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-30 a ledger of the right length that records something else after the run is unconfirmed', async () => {
  const { MigrationService: migrations, end } = await setup([
    ...emptyDatabase(),
    { statement: 'insert into "drizzle"' },
    { statement: /fixture/i },
    answered('to_regclass', { ledger: 'drizzle.__drizzle_migrations' }),
    answered(LEDGER, { ...must(recorded()[0]), hash: 'other' }),
  ]);

  const run = migrations.applyMigrations(TARGET, FIXTURE);

  await expect(run).rejects.toThrow(
    expect.objectContaining({
      constructor: MigrationUnconfirmedError,
      cause: refusal('ledger-mismatch', 0),
    }),
  );
  expect(end.mock.calls).toHaveLength(1);
});

test('DB-31 DB-32 the command applies the history to the target its three variables name, and says so', async () => {
  const { MigrationService: migrations, connected } =
    await setup(currentDatabase());

  const run = await migrations.migrateFromEnvironment(ENV, FIXTURE);

  expect(run).toStrictEqual({
    succeeded: true,
    line: 'Database migrations applied.',
  });
  expect(connected).toHaveLength(1);
  expect(
    Reflect.get(Object(connected[0]), 'connectionParameters'),
  ).toMatchObject({
    user: 'game_migrate',
    password: 'supersecret',
    host: '127.0.0.1',
    port: 1,
    database: 'game',
  });
});

test('DB-31 a missing variable fails the command before connecting and is named', async () => {
  const { MigrationService: migrations, connect } = await setup();

  const run = await migrations.migrateFromEnvironment(
    { DATABASE_URL: TARGET.connectionString },
    FIXTURE,
  );

  expect(run).toStrictEqual({
    succeeded: false,
    line: 'Migration not started: DB_MIGRATE_EXPECTED_DATABASE, DB_MIGRATE_EXPECTED_ROLE not set.',
  });
  expect(connect.mock.calls).toStrictEqual([]);
});

test.each([
  { folder: undefined, role: 'game_migrate', also: '' },
  { folder: '', role: 'game_migrate', also: '' },
  { folder: undefined, role: '', also: ', DB_MIGRATE_EXPECTED_ROLE' },
])(
  'DB-31 a folder argument of "$folder" with the role "$role" fails the command before connecting and all that is missing is named',
  async ({ folder, role, also }) => {
    const { MigrationService: migrations, connect } = await setup();

    const run = await migrations.migrateFromEnvironment(
      { ...ENV, DB_MIGRATE_EXPECTED_ROLE: role },
      folder,
    );

    expect(run).toStrictEqual({
      succeeded: false,
      line: `Migration not started: migrations folder argument${also} not set.`,
    });
    expect(connect.mock.calls).toStrictEqual([]);
  },
);

test('DB-31 DB-32 a failed command says so in one line that carries no URL, credential or driver message', async () => {
  const { MigrationService: migrations } = await setup([], () =>
    Promise.reject(
      new Error('connect ECONNREFUSED 127.0.0.1:1 for game_migrate'),
    ),
  );

  const run = await migrations.migrateFromEnvironment(ENV, FIXTURE);

  expect(run).toStrictEqual({
    succeeded: false,
    line: 'Migration failed before applying anything: the database could not be reached, did not answer or refused a check.',
  });
});

test('DB-31 DB-32 a refused command says the reason', async () => {
  const { MigrationService: migrations } = await setup();

  const run = await migrations.migrateFromEnvironment(
    { ...ENV, DATABASE_URL: `${TARGET.connectionString}?options=x` },
    FIXTURE,
  );

  expect(run).toStrictEqual({
    succeeded: false,
    line: 'Migration refused: url-option. Nothing was changed.',
  });
});

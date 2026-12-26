// The private database of an integration test, on the real server: DB-52, DB-53 and DB-55 to DB-60, DB-73,
// and that DB-54's refusal reaches the caller. Needs DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { afterAll, beforeAll, onTestFinished, test, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { MigrationHistoryClient } from '../../src/test-database/migration-history.client.js';
import { nameTemplate } from '../../src/test-database/migration-history.rules.js';
import type { TestDatabase } from '../../src/test-database/test-database.client.js';
import { createTestDatabase } from '../../src/test-database/test-database.module.js';
import { readJournal } from '../fixtures/journal.js';

const HISTORY = resolve(import.meta.dirname, '../../migrations');
/** The migration before the one that adds `story_attempt.recovery_examined_at`. */
const EARLIER = '0028_usage_metering';
/** An end of the history no other case uses, so that its template may be broken here. */
const INTERRUPTED = '0003_document_collections';
/** Another, whose template no run finds ready. */
const UNPREPARED = '0002_storyteller_profiles_and_skills';

let shared: TestDatabase;
/** Outside every test database, to see what the server holds. */
let server: Client;
beforeAll(async () => {
  server = new Client({ connectionString: process.env.DB_TEST_ADMIN_URL });
  await server.connect();
  shared = await createTestDatabase();
});
afterAll(async () => {
  // `before` may have failed part-way.
  const made: { shared?: TestDatabase } = { shared };
  await made.shared?.close();
  await server.end();
});

/** One closed when the case ends, whatever its result. */
async function ownDatabase(upTo?: string) {
  const database = await createTestDatabase(upTo === undefined ? {} : { upTo });
  onTestFinished(() => database.close());
  return database;
}

function nameOf(database: TestDatabase): string {
  return new URL(database.urls.admin).pathname.slice(1);
}

async function valueOf(client: Client, query: string, values?: unknown[]) {
  const { rows } = await client.query<{ value: unknown }>(query, values);
  return rows[0]?.value;
}
async function ledgerLength(database: TestDatabase): Promise<unknown> {
  return await valueOf(
    database.admin,
    `
  SELECT
    count(*)::int AS value
  FROM
    drizzle.__drizzle_migrations
`,
  );
}
async function databaseExists(name: string): Promise<unknown> {
  return await valueOf(
    server,
    `
  SELECT
    count(*)::int AS value
  FROM
    pg_database
  WHERE
    datname = $1
`,
    [name],
  );
}
const historyLength = readJournal(resolve(HISTORY, 'meta/_journal.json'))
  .entries.length;

test('DB-52 without arguments a database holds the whole history, no rows, and serves each login', async () => {
  assert.equal(await ledgerLength(shared), historyLength);
  const userOf = async (db: TestDatabase['db']) =>
    (
      await db.execute(sql`
  SELECT
    current_user AS name
`)
    ).rows[0]?.name;
  assert.equal(await userOf(shared.db), 'game_runtime');
  assert.equal(await userOf(shared.owner), 'game_migrate');
  assert.equal(
    await valueOf(
      shared.admin,
      `
  SELECT
    count(*)::int AS value
  FROM
    story
`,
    ),
    0,
  );
});

test("DB-52 the runtime login has a deployment's rights and no others", async () => {
  await shared.db.execute(
    sql`
  INSERT INTO
    "user" (id, name, email)
  VALUES
    ('rights', 'R', 'r@example.test')
`,
  );
  const runtime = await shared.openClient('runtime');
  await runtime.query(`
  SELECT
    nextval('public.story_tool_call_sequence_seq')
`);
  for (const statement of [
    'CREATE TABLE extra (id int)',
    'CREATE TEMPORARY TABLE extra (id int)',
    'CREATE SCHEMA extra',
    `
  SELECT
    setval('public.story_tool_call_sequence_seq', 1)
`,
    `
  SELECT
    *
  FROM
    drizzle.__drizzle_migrations
`,
    'SET ROLE game_migrate',
  ]) {
    await assert.rejects(
      runtime.query(statement),
      { code: '42501' },
      statement,
    );
  }
  const { rows } = await shared.admin.query(
    `
  SELECT
    rolname,
    rolcanlogin,
    rolsuper
    OR rolcreatedb
    OR rolcreaterole
    OR rolreplication
    OR rolbypassrls AS privileged
  FROM
    pg_roles
  WHERE
    rolname LIKE 'game\\_%'
    AND rolname IN ('game_migrate', 'game_runtime')
  ORDER BY
    rolname
`,
  );
  assert.deepEqual(rows, [
    { rolname: 'game_migrate', rolcanlogin: true, privileged: false },
    { rolname: 'game_runtime', rolcanlogin: true, privileged: false },
  ]);
});

test('DB-53 what one database holds is not in another', async () => {
  const other = await ownDatabase();
  await shared.db.execute(
    sql`
  INSERT INTO
    "user" (id, name, email)
  VALUES
    ('private', 'P', 'p@example.test')
`,
  );
  const count = `
  SELECT
    count(*)::int AS value
  FROM
    "user"
  WHERE
    id = 'private'
`;
  assert.equal(await valueOf(shared.admin, count), 1);
  assert.equal(await valueOf(other.admin, count), 0);
});

test('DB-53 ten databases created at once are all complete and distinct, the first on the server too', async () => {
  const template = nameTemplate(
    new MigrationHistoryClient(HISTORY).read(UNPREPARED),
  );
  await server.query(`DROP DATABASE IF EXISTS ${template}`);
  const made = await Promise.all(
    Array.from({ length: 10 }, () => ownDatabase(UNPREPARED)),
  );
  assert.equal(new Set(made.map(nameOf)).size, 10);
  assert.deepEqual(
    await Promise.all(made.map(ledgerLength)),
    made.map(() => 3),
  );
});

test('DB-54 a missing server names the command that starts one', async () => {
  const url = process.env.DB_TEST_ADMIN_URL;
  onTestFinished(() => {
    process.env.DB_TEST_ADMIN_URL = url;
  });
  delete process.env.DB_TEST_ADMIN_URL;
  await assert.rejects(
    createTestDatabase(),
    /DB_TEST_ADMIN_URL.*scripts\/test-services\.sh start/,
  );
});

test('DB-57 a database at an earlier migration keeps its rows when the rest applies', async () => {
  const database = await ownDatabase(EARLIER);
  const column = `
  SELECT
    count(*)::int AS value
  FROM
    information_schema.columns
  WHERE
    table_name = 'story_attempt'
    AND column_name = 'recovery_examined_at'
`;
  assert.equal(await ledgerLength(database), 29);
  assert.equal(await valueOf(database.admin, column), 0);
  await database.owner.execute(
    sql`
  INSERT INTO
    "user" (id, name, email)
  VALUES
    ('old', 'O', 'o@example.test')
`,
  );

  await database.migrate('0029_story_attempt_recovery_order');
  assert.equal(await ledgerLength(database), 30);
  assert.equal(await valueOf(database.admin, column), 1);

  await database.migrate();
  assert.equal(await ledgerLength(database), historyLength);
  assert.equal(
    await valueOf(
      database.admin,
      `
  SELECT
    count(*)::int AS value
  FROM
    "user"
  WHERE
    id = 'old'
`,
    ),
    1,
  );
});

test('DB-73 a template whose preparation was killed is prepared again', async () => {
  const template = nameTemplate(
    new MigrationHistoryClient(HISTORY).read(INTERRUPTED),
  );
  // What a killed process leaves: the database without its mark, and for a moment its session.
  await server.query(`DROP DATABASE IF EXISTS ${template}`);
  await server.query(`CREATE DATABASE ${template}`);
  const url = new URL(shared.urls.admin);
  url.pathname = `/${template}`;
  const dying = new Client({ connectionString: url.href });
  dying.on('error', () => undefined);
  await dying.connect();
  onTestFinished(() => dying.end());
  await dying.query('CREATE TABLE half_prepared (id int)');

  const database = await ownDatabase(INTERRUPTED);
  assert.equal(await ledgerLength(database), 4);
  assert.equal(
    await valueOf(
      database.admin,
      `
  SELECT
    to_regclass('public.half_prepared') AS value
`,
    ),
    null,
  );
});

test('DB-55 DB-56 DB-60 close ends what was opened and drops that database only', async () => {
  const roles = `
  SELECT
    array_agg(
      oid
      ORDER BY
        oid
    )::text AS value
  FROM
    pg_roles
  WHERE
    rolname IN ('game_migrate', 'game_runtime')
`;
  const template = `
  SELECT
    oid AS value
  FROM
    pg_database
  WHERE
    datname = '${nameTemplate(new MigrationHistoryClient(HISTORY).read())}'
`;
  const [rolesBefore, templateBefore] = [
    await valueOf(server, roles),
    await valueOf(server, template),
  ];
  assert.match(String(rolesBefore), /\d/);
  assert.match(String(templateBefore), /\d/);

  const database = await createTestDatabase();
  const client = await database.openClient('runtime');
  const pool = database.openDatabase('owner');
  await pool.checkConnection();
  const name = nameOf(database);
  assert.equal(await databaseExists(name), 1);
  await Promise.all([database.close(), database.close()]);

  await assert.rejects(
    client.query(`
  SELECT
    1
`),
  );
  await assert.rejects(pool.checkConnection());
  await assert.rejects(
    database.db.execute(sql`
  SELECT
    1
`),
  );
  assert.equal(await databaseExists(name), 0);
  // The same roles and the same template, neither dropped nor made anew.
  assert.equal(await valueOf(server, roles), rolesBefore);
  assert.equal(await valueOf(server, template), templateBefore);
});

/** Holds a table in one session and asks for it in `waiters` others, until `release`. */
async function blocked(database: TestDatabase, waiters: number) {
  const holder = await database.openClient('owner');
  await holder.query('BEGIN');
  await holder.query('LOCK TABLE story IN ACCESS EXCLUSIVE MODE');
  const waiting = await Promise.all(
    Array.from({ length: waiters }, () => database.openClient('runtime')),
  );
  const reads = waiting.map((client) =>
    client.query(`
  SELECT
    1
  FROM
    story
`),
  );
  return async () => {
    await holder.query('COMMIT');
    await Promise.all(reads);
  };
}

test('DB-59 the wait ends once the asked number of sessions wait for a lock', async () => {
  const database = await ownDatabase();
  const releaseOne = await blocked(database, 1);
  await database.waitUntilBlocked();
  await releaseOne();
  const releaseTwo = await blocked(database, 2);
  await database.waitUntilBlocked(2);
  await releaseTwo();
});

test("DB-59 another database's blocked session does not count, and the wait fails at its deadline", async () => {
  const busy = await ownDatabase();
  const release = await blocked(busy, 1);
  await busy.waitUntilBlocked();
  // The deadline is reached by moving the clock, not by sitting it out.
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const wait = assert.rejects(
    shared.waitUntilBlocked(),
    /no session waited for a lock within 5000 ms/,
  );
  vi.advanceTimersByTime(5001);
  await wait;
  await release();
});

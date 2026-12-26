// The rights of the read-only login on the real schema, in a disposable PostgreSQL (DB_TEST_ADMIN_URL).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, test } from 'vitest';
import {
  createDatabase,
  readDatabaseConfig,
} from '../../packages/foundation/db/dist/src/index.js';
import type { Database } from '../../packages/foundation/db/dist/src/index.js';
import { createTestDatabase } from '../../packages/foundation/db/dist/src/test-database/index.js';
import { codeOf } from './errors.ts';

const CREDENTIAL_TABLES = ['account', 'session', 'verification'];

type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

let database: TestDatabase;
let viewer: Database;

/** The connection of the viewer, one for the whole file. */
const query = (statement: string) => viewer.db.$client.query(statement);

beforeAll(async () => {
  const rights = readFileSync(
    new URL('data-viewer.sql', import.meta.url),
    'utf8',
  );
  database = await createTestDatabase();
  // Applying it again renews it: `connect` does so every time.
  await database.admin.query(rights);
  await database.admin.query(rights);
  const password = randomBytes(12).toString('hex');
  await database.admin.query(`alter role game_viewer password '${password}'`);
  const url = new URL(database.urls.admin);
  url.username = 'game_viewer';
  url.password = password;
  viewer = createDatabase(
    readDatabaseConfig({ DATABASE_URL: url.href, DB_POOL_MAX: '1' }),
    () => undefined,
  );
});

afterAll(async () => {
  await viewer.close();
  // The login belongs to the server, which other suites share. Its rights go with the database.
  await database.admin.query('drop owned by game_viewer');
  await database.admin.query('drop role game_viewer');
  await database.close();
});

test('DEV-38 the viewer reads every table but the credential ones', async () => {
  const { rows } = await database.admin.query<{ table: string; name: string }>(
    `select format('%I.%I', schemaname, tablename) as table, tablename as name
       from pg_tables where schemaname not in ('pg_catalog', 'information_schema')`,
  );
  assert.ok(rows.length > 60);
  const refused: string[] = [];
  for (const { table, name } of rows) {
    await query(`select * from ${table} limit 1`).catch((error: unknown) => {
      assert.equal(codeOf(error), '42501');
      refused.push(name);
    });
  }
  assert.deepEqual(refused.sort(), CREDENTIAL_TABLES);
});

test('DEV-23 the viewer’s sessions are read-only', async () => {
  await assert.rejects(query('delete from story'), { code: '25006' });
});

test.each([
  'delete from story',
  'create table mine (id int)',
  'create temporary table mine (id int)',
])(
  'DEV-23 the viewer changes nothing, also in a session it makes writable: %s',
  async (change) => {
    await query('set default_transaction_read_only = off');
    await assert.rejects(query(change), { code: '42501' });
    await query('reset default_transaction_read_only');
  },
);

test('DEV-23 DEV-39 the viewer has at most six connections, thirty seconds for a statement and no special right', async () => {
  const { rows } = await query(
    `select rolconnlimit, 'statement_timeout=30s' = any (rolconfig) as limited,
            rolsuper or rolcreatedb or rolcreaterole or rolbypassrls as privileged
       from pg_roles where rolname = 'game_viewer'`,
  );
  assert.deepEqual(rows, [
    { rolconnlimit: 6, limited: true, privileged: false },
  ]);
});

test('DEV-38 a table a later migration adds is readable at once', async () => {
  await database.admin.query(
    'set role game_migrate; create table later_one (id int); reset role',
  );
  await query('select * from later_one');
});

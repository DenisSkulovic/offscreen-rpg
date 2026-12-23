// The rights of the read-only login on the real schema, in a disposable PostgreSQL (DB_TEST_ADMIN_URL).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = join(HERE, '../../packages/commerce/usage');
const { Client } = createRequire(join(USAGE, 'package.json'))('pg');
const CREDENTIAL_TABLES = ['account', 'session', 'verification'];

test('DEV-23 the viewer reads every table but the credential ones and changes nothing', async () => {
  const rights = readFileSync(join(HERE, 'data-viewer.sql'), 'utf8');
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.test.json'], {
    cwd: USAGE,
  });
  const { createTestDatabase } = await import(
    pathToFileURL(join(USAGE, 'build/test/fixtures/database.js')).href
  );
  const database = await createTestDatabase();
  const password = randomBytes(12).toString('hex');
  let viewer;
  try {
    const { rows } = await database.admin.query(
      'select current_database() as name',
    );
    // Applying it again renews it: `connect` does so every time.
    await database.admin.query(rights);
    await database.admin.query(rights);
    await database.admin.query(`alter role game_viewer password '${password}'`);
    const url = new URL(process.env.DB_TEST_ADMIN_URL);
    url.username = 'game_viewer';
    url.password = password;
    url.pathname = `/${rows[0].name}`;
    viewer = new Client({ connectionString: url.href });
    await viewer.connect();
    const tables = await viewer.query(
      `select schemaname as schema, tablename as name from pg_tables
        where schemaname not in ('pg_catalog', 'information_schema')`,
    );
    assert.ok(tables.rows.length > 60);
    const refused = [];
    for (const { schema, name } of tables.rows) {
      await viewer
        .query(`select * from "${schema}"."${name}" limit 1`)
        .catch((error) => {
          assert.equal(error.code, '42501');
          refused.push(name);
        });
    }
    assert.deepEqual(refused.sort(), CREDENTIAL_TABLES);

    await assert.rejects(viewer.query('delete from story'), { code: '25006' });
    await viewer.query('set default_transaction_read_only = off');
    for (const change of [
      'delete from story',
      'create table mine (id int)',
      'create temporary table mine (id int)',
    ])
      await assert.rejects(viewer.query(change), { code: '42501' }, change);
    const limits = await viewer.query(
      `select rolconnlimit, current_setting('statement_timeout') as timeout,
              rolsuper or rolcreatedb or rolcreaterole or rolbypassrls as privileged
         from pg_roles where rolname = 'game_viewer'`,
    );
    assert.deepEqual(limits.rows, [
      { rolconnlimit: 6, timeout: '30s', privileged: false },
    ]);

    // A table a later migration adds is readable at once.
    await database.admin.query(
      'set role game_migrate; create table later_one (id int); reset role',
    );
    await viewer.query('select * from later_one');
  } finally {
    await viewer?.end();
    await database.close();
    const cleaner = new Client({
      connectionString: process.env.DB_TEST_ADMIN_URL,
    });
    await cleaner.connect();
    await cleaner.query('drop role if exists game_viewer');
    await cleaner.end();
  }
});

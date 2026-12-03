// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates and drops
// only uniquely named databases and roles of its own; never point at a real instance.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { createDatabase } from '../../src/database';
import { readDatabaseConfig } from '../../src/config';
import {
  applyMigrations,
  MigrationLockBusyError,
  MigrationStateError,
  MigrationTargetError,
  type MigrationTarget,
} from '../../src/migrations/migrate';
import { AppliedMigrationPrefixError } from '../../src/migrations/journal';

const ADMIN_URL = process.env.DB_TEST_ADMIN_URL;
assert.ok(ADMIN_URL, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
const FIXTURE = resolve(__dirname, '../../../test/fixtures/migrations');
const REAL_HISTORY = resolve(__dirname, '../../../migrations');

let admin: Client;
const created: { dbs: string[]; roles: string[] } = { dbs: [], roles: [] };

function urlFor(user: string, password: string, database: string): string {
  const url = new URL(ADMIN_URL!);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

type Fixture = { db: string; migrator: string; runtime: string; target: MigrationTarget; runtimeUrl: string };

async function provision(): Promise<Fixture> {
  const id = randomBytes(4).toString('hex');
  const db = `t_${id}`;
  const migrator = `m_${id}`;
  const runtime = `r_${id}`;
  const pw = randomBytes(8).toString('hex');
  await admin.query(`CREATE ROLE ${migrator} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
  await admin.query(`CREATE ROLE ${runtime} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
  await admin.query(`CREATE DATABASE ${db} OWNER ${migrator}`);
  await admin.query(`REVOKE CONNECT ON DATABASE ${db} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${runtime}`);
  created.dbs.push(db);
  created.roles.push(migrator, runtime);
  const owner = new Client({ connectionString: urlFor('postgres', new URL(ADMIN_URL!).password, db) });
  await owner.connect();
  await owner.query(`ALTER SCHEMA public OWNER TO ${migrator}`);
  await owner.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await owner.query(`GRANT USAGE ON SCHEMA public TO ${runtime}`);
  await owner.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtime}`);
  await owner.end();
  return {
    db, migrator, runtime,
    target: { connectionString: urlFor(migrator, pw, db), expectedDatabase: db, expectedRole: migrator },
    runtimeUrl: urlFor(runtime, pw, db),
  };
}

function ledgerCount(url: string): Promise<number> {
  return withClient(url, async (c) => (await c.query('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations')).rows[0].n);
}
async function withClient<T>(url: string, f: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try { return await f(c); } finally { await c.end(); }
}
function appendedHistory(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  cpSync(FIXTURE, dir, { recursive: true });
  writeFileSync(join(dir, '0001_append.sql'), 'ALTER TABLE db_component_fixture ADD COLUMN note text;\n');
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  journal.entries.push({ idx: 1, version: '7', when: 2, tag: '0001_append', breakpoints: true });
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

before(async () => {
  admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
});
after(async () => {
  for (const db of created.dbs) await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  for (const role of created.roles) await admin.query(`DROP ROLE IF EXISTS ${role}`);
  await admin.end();
});

test('migration: clean baseline, complete no-op, then reviewed append preserving rows', async () => {
  const f = await provision();
  await applyMigrations(f.target, FIXTURE);
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await withClient(f.target.connectionString, (c) => c.query('INSERT INTO db_component_fixture VALUES (1, 5)'));
  await applyMigrations(f.target, FIXTURE); // no-op
  assert.equal(await ledgerCount(f.target.connectionString), 1);
  await applyMigrations(f.target, appendedHistory());
  assert.equal(await ledgerCount(f.target.connectionString), 2);
  const rows = await withClient(f.target.connectionString, (c) => c.query('SELECT id, amount, note FROM db_component_fixture'));
  assert.deepEqual(rows.rows, [{ id: 1, amount: 5, note: null }]);
});

test('real baseline history applies cleanly', async () => {
  const f = await provision();
  await applyMigrations(f.target, REAL_HISTORY);
  assert.ok((await ledgerCount(f.target.connectionString)) >= 1);
});

test('wrong target: database, role, URL options and unknown schemes are refused before any DDL', async () => {
  const f = await provision();
  const other = await provision();
  await assert.rejects(applyMigrations({ ...f.target, expectedDatabase: other.db }, FIXTURE), MigrationTargetError);
  await assert.rejects(applyMigrations({ ...f.target, expectedRole: other.migrator }, FIXTURE), MigrationTargetError);
  await assert.rejects(
    applyMigrations({ ...f.target, connectionString: `${f.target.connectionString}?options=-c%20role%3Dpostgres` }, FIXTURE),
    MigrationTargetError,
  );
  await assert.rejects(applyMigrations({ ...f.target, connectionString: 'mysql://x/y' }, FIXTURE), MigrationTargetError);
  // The runtime credential is not a migrator even if expected names are changed to match it.
  await assert.rejects(
    applyMigrations({ connectionString: f.runtimeUrl, expectedDatabase: f.db, expectedRole: f.migrator }, FIXTURE),
    MigrationTargetError,
  );
  await assert.rejects(() => ledgerCount(f.target.connectionString)); // no ledger created
});

test('occupied database without a ledger and a tampered ledger are refused', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, (c) => c.query('CREATE TABLE foreign_thing (id int)'));
  await assert.rejects(applyMigrations(f.target, FIXTURE), MigrationStateError);

  const g = await provision();
  await applyMigrations(g.target, FIXTURE);
  await withClient(g.target.connectionString, (c) => c.query("UPDATE drizzle.__drizzle_migrations SET hash = 'x'"));
  await assert.rejects(applyMigrations(g.target, FIXTURE), AppliedMigrationPrefixError);
});

test('lock contention: a concurrent migrator is refused, not queued', async () => {
  const f = await provision();
  await withClient(f.target.connectionString, async (holder) => {
    await holder.query('SELECT pg_advisory_lock(683291351::bigint)');
    await assert.rejects(applyMigrations(f.target, FIXTURE), MigrationLockBusyError);
    await holder.query('SELECT pg_advisory_unlock(683291351::bigint)');
  });
  await applyMigrations(f.target, FIXTURE);
});

test('role isolation: runtime role cannot DDL, touch the ledger, switch roles or reach another database', async () => {
  const f = await provision();
  const other = await provision();
  await applyMigrations(f.target, FIXTURE);
  await withClient(f.runtimeUrl, async (c) => {
    await c.query('INSERT INTO db_component_fixture VALUES (2, 1)'); // allowed DML
    await assert.rejects(c.query('CREATE TABLE evil (id int)'), /permission denied/);
    await assert.rejects(c.query('DROP TABLE db_component_fixture'), /must be owner/);
    await assert.rejects(c.query("INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('x', 1)"), /permission denied/);
    await assert.rejects(c.query(`SET ROLE ${f.migrator}`), /permission denied/);
    await assert.rejects(c.query('CREATE SCHEMA s'), /permission denied/);
  });
  await assert.rejects(withClient(urlFor(f.runtime, new URL(f.runtimeUrl).password, other.db), (c) => c.query('SELECT 1')), /permission denied|not currently accepting/);
});

test('native Drizzle transactions: commit, rollback, savepoints and callback error identity', async () => {
  const f = await provision();
  await applyMigrations(f.target, FIXTURE);
  const database = createDatabase(readDatabaseConfig({ DATABASE_URL: f.target.connectionString }), () => {});
  const { db } = database;
  const count = async () => Number((await db.execute(sql`SELECT count(*)::int AS n FROM db_component_fixture`)).rows[0]!.n);
  await db.transaction(async (tx) => { await tx.execute(sql`INSERT INTO db_component_fixture VALUES (10, 1)`); });
  assert.equal(await count(), 1);
  const boom = new Error('boom');
  await assert.rejects(db.transaction(async (tx) => { await tx.execute(sql`INSERT INTO db_component_fixture VALUES (11, 1)`); throw boom; }), (e) => e === boom);
  assert.equal(await count(), 1);
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO db_component_fixture VALUES (12, 1)`);
    await assert.rejects(tx.transaction(async (inner) => {
      await inner.execute(sql`INSERT INTO db_component_fixture VALUES (13, 1)`);
      throw new Error('inner');
    }));
    await tx.transaction(async (inner) => { await inner.execute(sql`INSERT INTO db_component_fixture VALUES (14, 1)`); });
  });
  assert.equal(await count(), 3); // 10, 12, 14; the rolled-back savepoint left no row
  // A constraint failure aborts the transaction, the error is the database's, the pool still works.
  await assert.rejects(db.transaction(async (tx) => { await tx.execute(sql`INSERT INTO db_component_fixture VALUES (15, -1)`); }), (e: { cause?: { code?: string } }) => e.cause?.code === '23514');
  assert.equal(await count(), 3);
  await database.close();
});

test('pool: readiness succeeds, times out when saturated, rejects after close and when unreachable', async () => {
  const f = await provision();
  const config = { ...readDatabaseConfig({ DATABASE_URL: f.target.connectionString, DB_POOL_MAX: '1', DB_CONNECT_TIMEOUT_MS: '500' }) };
  const database = createDatabase(config, () => {});
  await database.checkConnection();
  const held = await database.db.$client.connect(); // saturate the single connection
  const started = Date.now();
  await assert.rejects(database.checkConnection());
  assert.ok(Date.now() - started < 3000);
  held.release();
  await database.checkConnection();
  const closing = database.close();
  assert.equal(database.close(), closing);
  await closing;
  await assert.rejects(database.checkConnection());

  const dead = createDatabase(readDatabaseConfig({ DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x', DB_CONNECT_TIMEOUT_MS: '500' }), () => {});
  await assert.rejects(dead.checkConnection());
  await dead.close();
});


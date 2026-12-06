// Native disposable fixture for the Document Collections native suite (LIB-Q1-Q3, chunk storage).
// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL; never point it at a
// real instance. It creates its own database and the exact `game_migrate` / `game_runtime`
// roles (migration 0001 asserts those names), refuses to adopt preexisting ones, applies the
// real migration history, and on cleanup drops only what it created. Serial use only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { applyMigrations, type MigrationTarget } from '@offscreen/db/migrate';

// dist/test/fixtures -> test -> dist -> document-collections -> platform -> packages -> repository root.
const REPO_ROOT = resolve(__dirname, '../../../../../..');
const REAL_HISTORY = resolve(REPO_ROOT, 'packages/foundation/db/migrations');

export const MIGRATOR = 'game_migrate';
export const RUNTIME = 'game_runtime';
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

export interface CollectionsFixture {
  /** Runtime-role client, as the application uses it. */
  readonly runtime: Database['db'];
  /** Migrator-role connection string, for setup that the runtime may not do. */
  readonly migratorUrl: string;
  cleanup(): Promise<void>;
}

function urlFor(admin: URL, user: string, password: string, database: string) {
  const url = new URL(admin.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

export async function provision(): Promise<CollectionsFixture> {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  const adminUrl = new URL(raw);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(adminUrl.hostname),
    'admin URL must be loopback',
  );
  const adminPassword = decodeURIComponent(adminUrl.password);
  const admin = new Client({ connectionString: raw });
  admin.on('error', () => undefined); // a server restart under the test kills this idle connection
  await admin.connect();

  const mine = { db: undefined as string | undefined, roles: [] as string[] };
  let runtimeDb: Database | undefined;
  const cleanup = async () => {
    await runtimeDb?.close().catch(() => undefined);
    // The server may have been restarted under the test (RET_PERF cold pass), which kills
    // this long-lived admin connection; clean up over a fresh one.
    const live = new Client({ connectionString: raw });
    await live.connect();
    try {
      if (mine.db)
        await live.query(`DROP DATABASE IF EXISTS ${mine.db} WITH (FORCE)`);
      for (const role of mine.roles.reverse())
        await live.query(`DROP ROLE IF EXISTS ${role}`);
    } finally {
      await live.end();
      await admin.end().catch(() => undefined);
    }
  };

  try {
    const who = (
      await admin.query(
        `SELECT pg_is_in_recovery() AS recovery,
                (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS super`,
      )
    ).rows[0];
    assert.deepEqual([who.recovery, who.super], [false, true]);
    const taken = await admin.query(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1)',
      [[MIGRATOR, RUNTIME]],
    );
    assert.equal(
      taken.rowCount,
      0,
      'refusing preexisting game_migrate/game_runtime',
    );

    const db = `dcl_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(12).toString('hex');
    await admin.query(
      `CREATE ROLE ${MIGRATOR} ${ORDINARY} PASSWORD '${password}'`,
    );
    mine.roles.push(MIGRATOR);
    await admin.query(
      `CREATE ROLE ${RUNTIME} ${ORDINARY} PASSWORD '${password}'`,
    );
    mine.roles.push(RUNTIME);
    await admin.query(`CREATE DATABASE ${db}`);
    mine.db = db;
    await admin.query(
      `REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`,
    );
    await admin.query(`GRANT CONNECT, CREATE ON DATABASE ${db} TO ${MIGRATOR}`);
    await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${RUNTIME}`);

    // Bootstrap-equivalent ownership and defaults, as the Usage ACL assertion requires.
    const owner = new Client({
      connectionString: urlFor(adminUrl, 'postgres', adminPassword, db),
    });
    await owner.connect();
    try {
      await owner.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await owner.query(`ALTER SCHEMA public OWNER TO ${MIGRATOR}`);
      await owner.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${MIGRATOR}`);
      await owner.query(`GRANT USAGE ON SCHEMA public TO ${RUNTIME}`);
      await owner.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${RUNTIME}`,
      );
      await owner.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${MIGRATOR} IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${RUNTIME}`,
      );
    } finally {
      await owner.end();
    }

    const migratorUrl = urlFor(adminUrl, MIGRATOR, password, db);
    const target: MigrationTarget = {
      connectionString: migratorUrl,
      expectedDatabase: db,
      expectedRole: MIGRATOR,
    };
    await applyMigrations(target, REAL_HISTORY);

    runtimeDb = createDatabase(
      readDatabaseConfig({
        DATABASE_URL: urlFor(adminUrl, RUNTIME, password, db),
        DB_POOL_MAX: '8',
      }),
      () => undefined,
    );
    return { runtime: runtimeDb.db, migratorUrl, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

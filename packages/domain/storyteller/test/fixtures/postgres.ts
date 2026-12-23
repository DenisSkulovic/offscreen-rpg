// Native disposable fixture for the Storyteller integration suite (STO-Q1, STO-Q2).
// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL; never point it at a
// real instance. It creates its own database and the exact `game_migrate` / `game_runtime`
// roles (migration 0001 asserts those names), refuses to adopt preexisting ones, applies the
// real migration history, and on cleanup drops only what it created. Serial use only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { must } from './must.js';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import {
  createMigrationService,
  type MigrationTarget,
} from '@offscreen/db/migrate';

// build/test/fixtures -> test -> build -> storyteller -> domain -> packages -> repository root.
const REPO_ROOT = resolve(__dirname, '../../../../../..');
const REAL_HISTORY = resolve(REPO_ROOT, 'packages/foundation/db/migrations');

export const MIGRATOR = 'game_migrate';
export const RUNTIME = 'game_runtime';
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

export interface StorytellerFixture {
  /** Runtime-role client, as the application uses it. */
  readonly runtime: Database['db'];
  /** Migrator-role connection string, for setup that the runtime may not do. */
  readonly migratorUrl: string;
  /** A further runtime-role pool of its own; cleanup closes it. */
  connectRuntime(): Database['db'];
  cleanup(): Promise<void>;
}

function urlFor(admin: URL, user: string, password: string, database: string) {
  const url = new URL(admin.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

export async function provision(): Promise<StorytellerFixture> {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  const adminUrl = new URL(raw);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(adminUrl.hostname),
    'admin URL must be loopback',
  );
  const adminPassword = decodeURIComponent(adminUrl.password);
  const admin = new Client({ connectionString: raw });
  await admin.connect();

  const mine = { db: undefined as string | undefined, roles: [] as string[] };
  const pools: Database[] = [];
  const cleanup = async () => {
    for (const pool of pools) {
      await pool.close().catch(() => undefined);
    }
    if (mine.db) {
      await admin.query(`DROP DATABASE IF EXISTS ${mine.db} WITH (FORCE)`);
    }
    for (const role of mine.roles.reverse()) {
      await admin.query(`DROP ROLE IF EXISTS ${role}`);
    }
    await admin.end();
  };

  try {
    const who = must(
      (
        await admin.query<{ recovery: boolean; super: boolean }>(
          `SELECT pg_is_in_recovery() AS recovery,
                (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS super`,
        )
      ).rows[0],
      'role facts',
    );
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

    const db = `sto_${randomBytes(4).toString('hex')}`;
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
    await createMigrationService().applyMigrations(target, REAL_HISTORY);

    const connectRuntime = () => {
      const pool = createDatabase(
        readDatabaseConfig({
          DATABASE_URL: urlFor(adminUrl, RUNTIME, password, db),
          DB_POOL_MAX: '8',
        }),
        () => undefined,
      );
      pools.push(pool);
      return pool.db;
    };
    return { runtime: connectRuntime(), migratorUrl, connectRuntime, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

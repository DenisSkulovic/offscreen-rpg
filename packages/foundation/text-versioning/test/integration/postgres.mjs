// Disposable PostgreSQL for the store's specification tests. DB_TEST_ADMIN_URL names a loopback
// superuser of a throwaway instance, never a real one. The fixture creates its own database and
// the `game_migrate` and `game_runtime` roles the history expects, refuses to adopt existing
// ones, applies the real migration history and drops only what it created. Serial use only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';

const HISTORY = fileURLToPath(
  new URL('../../../db/migrations', import.meta.url),
);
const ROLES = ['game_migrate', 'game_runtime'];
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

function at(base, user, password, database) {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

async function run(url, statements) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const statement of statements) {
      await client.query(statement);
    }
  } finally {
    await client.end();
  }
}

/**
 * @returns {Promise<{ runtime: import('@offscreen/db').Db, migratorUrl: string, runtimeUrl: string, superUrl: string, cleanup(): Promise<void> }>}
 */
export async function provision() {
  const admin = process.env.DB_TEST_ADMIN_URL;
  assert.ok(admin, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  const base = new URL(admin);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname));
  const superPassword = decodeURIComponent(base.password);
  const database = `tvs_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const created = { database: false, roles: [] };
  let opened;

  const cleanup = async () => {
    await opened?.close().catch(() => undefined);
    await run(admin, [
      ...(created.database
        ? [`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`]
        : []),
      ...created.roles.reverse().map((role) => `DROP ROLE IF EXISTS ${role}`),
    ]);
  };

  try {
    const probe = new pg.Client({ connectionString: admin });
    await probe.connect();
    const taken = await probe
      .query('SELECT 1 FROM pg_roles WHERE rolname = ANY($1)', [ROLES])
      .finally(() => probe.end());
    assert.equal(taken.rowCount, 0, `refusing preexisting ${ROLES.join(', ')}`);
    for (const role of ROLES) {
      await run(admin, [
        `CREATE ROLE ${role} ${ORDINARY} PASSWORD '${password}'`,
      ]);
      created.roles.push(role);
    }
    await run(admin, [`CREATE DATABASE ${database}`]);
    created.database = true;
    await run(admin, [
      `REVOKE CONNECT, TEMPORARY ON DATABASE ${database} FROM PUBLIC`,
      `GRANT CONNECT, CREATE ON DATABASE ${database} TO game_migrate`,
      `GRANT CONNECT ON DATABASE ${database} TO game_runtime`,
    ]);
    await run(at(admin, base.username, superPassword, database), [
      'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
      'ALTER SCHEMA public OWNER TO game_migrate',
      'GRANT USAGE ON SCHEMA public TO game_runtime',
      'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime',
      'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime',
    ]);
    const migratorUrl = at(admin, 'game_migrate', password, database);
    await createMigrationService().applyMigrations(
      {
        connectionString: migratorUrl,
        expectedDatabase: database,
        expectedRole: 'game_migrate',
      },
      HISTORY,
    );
    const runtimeUrl = at(admin, 'game_runtime', password, database);
    opened = createDatabase(
      readDatabaseConfig({ DATABASE_URL: runtimeUrl, DB_POOL_MAX: '4' }),
      () => undefined,
    );
    return {
      runtime: opened.db,
      migratorUrl,
      runtimeUrl,
      superUrl: at(admin, base.username, superPassword, database),
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** The SQLSTATE of a failed statement, on the error or on the driver error it wraps. */
export function sqlState(error) {
  for (const candidate of [error?.cause, error]) {
    if (typeof candidate?.code === 'string') {
      return candidate.code;
    }
  }
  return undefined;
}

/** Runs one statement as the role of `url`, over its own connection. */
export async function asRole(url, text, params = []) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

/** Resolves once a statement on this database waits for a lock another transaction holds. */
export async function waitsForLock(superUrl) {
  const deadline = Date.now() + 5000;
  const waiting = `SELECT 1 FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'`;
  while ((await asRole(superUrl, waiting)).rowCount === 0) {
    assert.ok(Date.now() < deadline, 'no statement waits for a lock');
  }
}

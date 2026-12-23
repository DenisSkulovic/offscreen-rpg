// Disposable PostgreSQL for the model-execution specification tests. DB_TEST_ADMIN_URL names ONE
// loopback superuser of a throwaway instance, never a real one. The fixture creates its own database
// and the `game_migrate` and `game_runtime` roles the history expects, refuses to adopt existing ones,
// applies the real migration history (which creates `model_call`) and drops only what it created. Serial use only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';
import { REPO_ROOT } from './repo-root.js';

const HISTORY = resolve(REPO_ROOT, 'packages/foundation/db/migrations');
const MIGRATOR = 'game_migrate';
const RUNTIME = 'game_runtime';
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

export interface Fixture {
  /** Runtime-role client, as the application uses it. */
  readonly runtime: Database['db'];
  /** Migrator-role client: the role that may set Usage limits. */
  readonly owner: Database['db'];
  /** Migrator-role connection string. */
  readonly migratorUrl: string;
  /** Runs one statement as the migrator over its own connection. */
  sql(
    text: string,
    params?: readonly unknown[],
  ): Promise<readonly Record<string, unknown>[]>;
  cleanup(): Promise<void>;
}

function urlFor(admin: URL, user: string, password: string, database: string) {
  const url = new URL(admin.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

export async function provision(): Promise<Fixture> {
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
  let runtimeDb: Database | undefined;
  let ownerDb: Database | undefined;
  const cleanup = async () => {
    await runtimeDb?.close().catch(() => undefined);
    await ownerDb?.close().catch(() => undefined);
    if (mine.db) {
      await admin.query(`DROP DATABASE IF EXISTS ${mine.db} WITH (FORCE)`);
    }
    for (const role of mine.roles.reverse()) {
      await admin.query(`DROP ROLE IF EXISTS ${role}`);
    }
    await admin.end();
  };

  try {
    const taken = await admin.query(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1)',
      [[MIGRATOR, RUNTIME]],
    );
    assert.equal(
      taken.rowCount,
      0,
      'refusing preexisting game_migrate/game_runtime',
    );
    const db = `mex_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(12).toString('hex');
    for (const role of [MIGRATOR, RUNTIME]) {
      await admin.query(
        `CREATE ROLE ${role} ${ORDINARY} PASSWORD '${password}'`,
      );
      mine.roles.push(role);
    }
    await admin.query(`CREATE DATABASE ${db}`);
    mine.db = db;
    await admin.query(
      `REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`,
    );
    await admin.query(`GRANT CONNECT, CREATE ON DATABASE ${db} TO ${MIGRATOR}`);
    await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${RUNTIME}`);

    const owner = new Client({
      connectionString: urlFor(adminUrl, adminUrl.username, adminPassword, db),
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
    await createMigrationService().applyMigrations(
      {
        connectionString: migratorUrl,
        expectedDatabase: db,
        expectedRole: MIGRATOR,
      },
      HISTORY,
    );
    const sql: Fixture['sql'] = async (text, params = []) => {
      const client = new Client({ connectionString: migratorUrl });
      await client.connect();
      try {
        return (await client.query<Record<string, unknown>>(text, [...params]))
          .rows;
      } finally {
        await client.end();
      }
    };
    runtimeDb = createDatabase(
      readDatabaseConfig({
        DATABASE_URL: urlFor(adminUrl, RUNTIME, password, db),
        DB_POOL_MAX: '8',
      }),
      () => undefined,
    );
    ownerDb = createDatabase(
      readDatabaseConfig({ DATABASE_URL: migratorUrl, DB_POOL_MAX: '2' }),
      () => undefined,
    );
    return {
      runtime: runtimeDb.db,
      owner: ownerDb.db,
      migratorUrl,
      sql,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

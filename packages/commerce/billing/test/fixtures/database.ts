// Runs against ONE disposable PostgreSQL: the superuser URL in BILLING_TEST_ADMIN_URL when it is
// set, otherwise a throwaway container that Testcontainers starts and removes (needs Docker).
// Creates one fresh database with the real migration history and removes it, and any role it
// created, after.
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';

// build/test/fixtures -> repository root.
const HISTORY = resolve(__dirname, '../../../../../foundation/db/migrations');
const ROLES = ['game_migrate', 'game_runtime'] as const;

export interface TestDatabase {
  /** The runtime role's client. */
  readonly db: Db;
  /** A superuser session on the test database, for setup and inspection. */
  readonly admin: Client;
  close(): Promise<void>;
}

/** The value, or a descriptive failure when a test premise does not hold. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

/** The same major version as development and release. */
const POSTGRES_IMAGE = 'postgres:18.7';

let adminBase = process.env.BILLING_TEST_ADMIN_URL;

/** Starts the throwaway server unless one was given; returns how to stop what was started. */
async function ensureServer(): Promise<() => Promise<void>> {
  if (adminBase !== undefined) {
    return () => Promise.resolve();
  }
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  adminBase = container.getConnectionUri();
  return async () => {
    await container.stop();
  };
}

const adminUrl = (
  database: string,
  user?: string,
  password?: string,
): string => {
  const url = new URL(must(adminBase, 'a disposable PostgreSQL server'));
  url.pathname = `/${database}`;
  if (user !== undefined) {
    url.username = user;
    url.password = must(password, 'a password for the named role');
  }
  return url.toString();
};

export async function createTestDatabase(): Promise<TestDatabase> {
  const stopServer = await ensureServer();
  const name = `billing_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const server = new Client({ connectionString: adminUrl('postgres') });
  await server.connect();
  const created: string[] = [];
  for (const role of ROLES) {
    const exists = await server.query(
      'select 1 from pg_roles where rolname = $1',
      [role],
    );
    if (exists.rowCount === 0) {
      await server.query(
        `create role ${role} login nosuperuser nocreatedb nocreaterole`,
      );
      created.push(role);
    }
    await server.query(`alter role ${role} login password '${password}'`);
  }
  await server.query(`create database ${name}`);
  await server.query(
    `grant connect, create on database ${name} to game_migrate`,
  );
  await server.query(`grant connect on database ${name} to game_runtime`);

  const admin = new Client({ connectionString: adminUrl(name) });
  await admin.connect();
  await admin.query(`
    alter schema public owner to game_migrate;
    grant usage on schema public to game_runtime;
    alter default privileges for role game_migrate in schema public
      grant select, insert, update, delete on tables to game_runtime;
    alter default privileges for role game_migrate in schema public
      grant usage, select on sequences to game_runtime;`);
  await applyMigrations(
    {
      connectionString: adminUrl(name, 'game_migrate', password),
      expectedDatabase: name,
      expectedRole: 'game_migrate',
    },
    HISTORY,
  );
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: adminUrl(name, 'game_runtime', password),
    }),
    () => {
      void 0;
    },
  );
  return {
    db: database.db,
    admin,
    async close() {
      await database.close();
      await admin.end();
      await server.query(`drop database ${name} with (force)`);
      for (const role of created) {
        await server.query(`drop role ${role}`);
      }
      await server.end();
      await stopServer();
    },
  };
}

// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates one fresh
// database with the real migration history and removes it, and any role it created, after.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';

// build/test/fixtures -> the repository root.
const ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../..',
);
const HISTORY = resolve(ROOT, 'packages/foundation/db/migrations');
const GRANTS = resolve(ROOT, 'infra/development/admin-allowance-grants.sql');
const ROLES = ['game_migrate', 'game_runtime', 'game_admin_allowance'] as const;

export interface TestDatabase {
  /** The runtime role's client: AuthN reads and audit inserts. */
  readonly db: Db;
  /** The `game_admin_allowance` login, with exactly the local grant file's rights. */
  readonly usageDb: Db;
  /** The migrator's client, for provisioning (platform limits). */
  readonly owner: Db;
  /** A superuser session on the test database, for setup and inspection. */
  readonly admin: pg.Client;
  close(): Promise<void>;
}

const urlOf = (database: string, user?: string, password?: string): string => {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (a disposable instance only)');
  const url = new URL(raw);
  url.pathname = `/${database}`;
  if (user !== undefined && password !== undefined) {
    url.username = user;
    url.password = password;
  }
  return url.toString();
};

/** What `postgres-init.sh` and local Admin setup give the roles, beyond a plain login. */
const LOCAL_ROLES = [
  'alter role game_migrate connection limit 2',
  'alter role game_runtime connection limit 8',
  'alter role game_admin_allowance noinherit connection limit 2',
];
/* The local server is dedicated, so PUBLIC is closed on these; reopened on close. */
const SHARED_DATABASES = ['postgres', 'template1'];

/**
 * `local` makes the roles and the database as the local setup does, under its database
 * name `game`, so that both login checks can report nothing.
 */
export async function createTestDatabase({
  local = false,
} = {}): Promise<TestDatabase> {
  const name = local ? 'game' : `admin_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const server = new pg.Client({ connectionString: urlOf('postgres') });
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
  if (local) {
    for (const statement of LOCAL_ROLES) {
      await server.query(statement);
    }
    for (const database of [name, ...SHARED_DATABASES]) {
      await server.query(
        `revoke connect, temporary on database ${database} from public`,
      );
    }
  }
  await server.query(
    `grant connect, create on database ${name} to game_migrate`,
  );
  await server.query(`grant connect on database ${name} to game_runtime`);

  const admin = new pg.Client({ connectionString: urlOf(name) });
  await admin.connect();
  await admin.query(`
    alter schema public owner to game_migrate;
    grant usage on schema public to game_runtime;
    alter default privileges for role game_migrate in schema public
      grant select, insert, update, delete on tables to game_runtime;`);
  await createMigrationService().applyMigrations(
    {
      connectionString: urlOf(name, 'game_migrate', password),
      expectedDatabase: name,
      expectedRole: 'game_migrate',
    },
    HISTORY,
  );
  // The grant file names the local database; here it is this test database.
  await admin.query(
    readFileSync(GRANTS, 'utf8').replace(
      'ON DATABASE game ',
      `ON DATABASE ${name} `,
    ),
  );
  const open = (role: string) =>
    createDatabase(
      readDatabaseConfig({ DATABASE_URL: urlOf(name, role, password) }),
      () => {
        void 0;
      },
    );
  const database = open('game_runtime');
  const usage = open('game_admin_allowance');
  const owner = open('game_migrate');
  return {
    db: database.db,
    usageDb: usage.db,
    owner: owner.db,
    admin,
    async close() {
      await database.close();
      await usage.close();
      await owner.close();
      await admin.end();
      await server.query(`drop database ${name} with (force)`);
      if (local) {
        for (const database of SHARED_DATABASES) {
          await server.query(
            `grant connect, temporary on database ${database} to public`,
          );
        }
      }
      for (const role of created) {
        await server.query(`drop role ${role}`);
      }
      await server.end();
    },
  };
}

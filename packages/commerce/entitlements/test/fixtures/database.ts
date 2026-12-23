// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates one
// fresh database with the real migration history and removes it, and any role it created, after.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';

// build/test/fixtures -> repository root.
const HISTORY = resolve(__dirname, '../../../../../foundation/db/migrations');
const ROLES = ['game_migrate', 'game_runtime'] as const;

export interface TestDatabase {
  /** The runtime role's client. */
  readonly db: Db;
  /** A superuser session on the test database, for setup and inspection. */
  readonly admin: Client;
  /** Applies the rest of the real migration history, as a deployment's upgrade does. */
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/** A copy of the migration history that ends at the migration tagged `last`. */
function historyUpTo(last: string): string {
  const folder = mkdtempSync(join(tmpdir(), 'entitlements-history-'));
  mkdirSync(join(folder, 'meta'));
  const parsed: unknown = JSON.parse(
    readFileSync(join(HISTORY, 'meta', '_journal.json'), 'utf8'),
  );
  assert.ok(typeof parsed === 'object' && parsed !== null);
  const entries: unknown = Reflect.get(parsed, 'entries');
  assert.ok(Array.isArray(entries));
  const tags = entries.map((entry: unknown) => {
    assert.ok(typeof entry === 'object' && entry !== null);
    const tag: unknown = Reflect.get(entry, 'tag');
    assert.ok(typeof tag === 'string');
    return tag;
  });
  const end = tags.indexOf(last);
  assert.ok(end >= 0, `no migration tagged ${last}`);
  writeFileSync(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({ ...parsed, entries: entries.slice(0, end + 1) }),
  );
  for (const tag of tags.slice(0, end + 1)) {
    copyFileSync(join(HISTORY, `${tag}.sql`), join(folder, `${tag}.sql`));
  }
  return folder;
}

/** The value, or a descriptive failure when a test premise does not hold. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

const adminUrl = (
  database: string,
  user?: string,
  password?: string,
): string => {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (a disposable instance only)');
  const url = new URL(raw);
  url.pathname = `/${database}`;
  if (user !== undefined) {
    url.username = user;
    url.password = must(password, 'a password for the named role');
  }
  return url.toString();
};

/** A fresh database migrated through `upTo` (a migration tag), or through the whole history. */
export async function createTestDatabase(upTo?: string): Promise<TestDatabase> {
  const name = `entitlements_${randomBytes(4).toString('hex')}`;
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
      grant select, insert, update, delete on tables to game_runtime;`);
  const migrator = {
    connectionString: adminUrl(name, 'game_migrate', password),
    expectedDatabase: name,
    expectedRole: 'game_migrate',
  };
  await createMigrationService().applyMigrations(
    migrator,
    upTo === undefined ? HISTORY : historyUpTo(upTo),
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
    async migrate() {
      await createMigrationService().applyMigrations(migrator, HISTORY);
    },
    async close() {
      await database.close();
      await admin.end();
      await server.query(`drop database ${name} with (force)`);
      for (const role of created) {
        await server.query(`drop role ${role}`);
      }
      await server.end();
    },
  };
}

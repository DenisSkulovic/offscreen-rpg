// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL. Creates one fresh
// database with the real migration history and removes it, and any role it created, after.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import { z } from 'zod';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';
import { must } from './must.js';

// build/test/fixtures -> repository root.
const HISTORY = resolve(__dirname, '../../../../../foundation/db/migrations');
const ROLES = ['game_migrate', 'game_runtime'] as const;

export interface TestDatabase {
  /** The runtime role's client: what Story Play runs as. */
  readonly db: Db;
  /** The migrator's client: the provisioning scripts' login, the only test login that sets limits. */
  readonly owner: Db;
  /** A superuser session on the test database, for setup and inspection. */
  readonly admin: Client;
  /** Applies the rest of the real history, or only up to `lastTag`. */
  migrate(lastTag?: string): Promise<void>;
  close(): Promise<void>;
}

/** A copy of the real history that ends at `lastTag`. */
function historyUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'usage-history-'));
  cpSync(HISTORY, dir, { recursive: true });
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = z
    .looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) })
    .parse(JSON.parse(readFileSync(journalPath, 'utf8')));
  const last = journal.entries.findIndex((e) => e.tag === lastTag);
  assert.ok(last >= 0, `no migration ${lastTag}`);
  for (const entry of journal.entries.slice(last + 1)) {
    rmSync(join(dir, `${entry.tag}.sql`));
    rmSync(join(dir, `meta/${entry.tag.slice(0, 4)}_snapshot.json`));
  }
  journal.entries = journal.entries.slice(0, last + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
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
    url.password = must(password, 'password');
  }
  return url.toString();
};

/** A fresh database migrated to the end of the history, or only up to `lastTag`. */
export async function createTestDatabase(
  lastTag?: string,
): Promise<TestDatabase> {
  const name = `usage_${randomBytes(4).toString('hex')}`;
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
  // As the other units' fixtures and a least-privilege bootstrap: no one creates temporary tables.
  await server.query(
    `revoke connect, temporary on database ${name} from public`,
  );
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
  const target = {
    connectionString: adminUrl(name, 'game_migrate', password),
    expectedDatabase: name,
    expectedRole: 'game_migrate',
  };
  await createMigrationService().applyMigrations(
    target,
    lastTag === undefined ? HISTORY : historyUpTo(lastTag),
  );
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: adminUrl(name, 'game_runtime', password),
    }),
    () => {
      void 0;
    },
  );
  const owner = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: adminUrl(name, 'game_migrate', password),
    }),
    () => {
      void 0;
    },
  );
  return {
    db: database.db,
    owner: owner.db,
    admin,
    migrate: (until) =>
      createMigrationService().applyMigrations(
        target,
        until === undefined ? HISTORY : historyUpTo(until),
      ),
    async close() {
      await database.close();
      await owner.close();
      await admin.end();
      await server.query(`drop database ${name} with (force)`);
      for (const role of created) {
        await server.query(`drop role ${role}`);
      }
      await server.end();
    },
  };
}

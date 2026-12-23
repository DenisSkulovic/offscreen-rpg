// Native disposable fixture for the Document Collections native suite (LIB-Q1-Q3, chunk storage).
// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL; never point it at a
// real instance. It creates its own database and the exact `game_migrate` / `game_runtime`
// roles (migration 0001 asserts those names), refuses to adopt preexisting ones, applies the
// real migration history, and on cleanup drops only what it created. Serial use only.
import { must } from './must.js';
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
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import {
  createMigrationService,
  type MigrationTarget,
} from '@offscreen/db/migrate';

// build/test/fixtures -> test -> build -> document-collections -> platform -> packages -> repository root.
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
  /** Superuser connection string to this fixture's own database (seeding that bypasses FKs). */
  readonly superUrl: string;
  /** Applies the migrations that `stopAfter` held back; a no-op when none were. */
  applyRemaining(): Promise<void>;
  cleanup(): Promise<void>;
}

export interface ProvisionOptions {
  /** Apply the history only through this migration tag (for example `0004_stories`). */
  readonly stopAfter?: string;
}

/** The migration journal; other fields are kept as they are when the copy is written. */
const JOURNAL = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number(), tag: z.string() })),
});

/** A copy of the real history ending at `tag`, for a migration-in-the-middle test. */
function truncatedHistory(tag: string): { folder: string; remove(): void } {
  const root = mkdtempSync(join(tmpdir(), 'wvw10-history-'));
  const journalPath = join(REAL_HISTORY, 'meta/_journal.json');
  const journal = JOURNAL.parse(JSON.parse(readFileSync(journalPath, 'utf8')));
  const last = journal.entries.findIndex((entry) => entry.tag === tag);
  assert.ok(last >= 0, `unknown migration tag ${tag}`);
  const kept = journal.entries.slice(0, last + 1);
  cpSync(join(REAL_HISTORY, 'meta'), join(root, 'meta'), { recursive: true });
  for (const entry of journal.entries) {
    const keep = kept.includes(entry);
    if (keep) {
      cpSync(
        join(REAL_HISTORY, `${entry.tag}.sql`),
        join(root, `${entry.tag}.sql`),
      );
    } else {
      rmSync(
        join(
          root,
          'meta',
          `${String(entry.idx).padStart(4, '0')}_snapshot.json`,
        ),
        { force: true },
      );
    }
  }
  writeFileSync(
    join(root, 'meta/_journal.json'),
    JSON.stringify({ ...journal, entries: kept }, null, 2),
  );
  return {
    folder: root,
    remove: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

function urlFor(admin: URL, user: string, password: string, database: string) {
  const url = new URL(admin.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

export async function provision(
  options: ProvisionOptions = {},
): Promise<CollectionsFixture> {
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
      if (mine.db) {
        await live.query(`DROP DATABASE IF EXISTS ${mine.db} WITH (FORCE)`);
      }
      for (const role of mine.roles.reverse()) {
        await live.query(`DROP ROLE IF EXISTS ${role}`);
      }
    } finally {
      await live.end();
      await admin.end().catch(() => undefined);
    }
  };

  try {
    const who = must(
      (
        await admin.query<{ recovery: boolean; super: boolean }>(
          `SELECT pg_is_in_recovery() AS recovery,
                (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS super`,
        )
      ).rows[0],
      'role probe row',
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
    if (options.stopAfter === undefined) {
      await createMigrationService().applyMigrations(target, REAL_HISTORY);
    } else {
      const partial = truncatedHistory(options.stopAfter);
      try {
        await createMigrationService().applyMigrations(target, partial.folder);
      } finally {
        partial.remove();
      }
    }

    runtimeDb = createDatabase(
      readDatabaseConfig({
        DATABASE_URL: urlFor(adminUrl, RUNTIME, password, db),
        DB_POOL_MAX: '8',
      }),
      () => undefined,
    );
    return {
      runtime: runtimeDb.db,
      migratorUrl,
      superUrl: urlFor(adminUrl, 'postgres', adminPassword, db),
      applyRemaining: () =>
        options.stopAfter === undefined
          ? Promise.resolve()
          : createMigrationService().applyMigrations(target, REAL_HISTORY),
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** The SQLSTATE of a failed statement: on the error, or on the driver error it wraps. */
export function sqlErrorCode(error: unknown): string | undefined {
  for (const candidate of [Reflect.get(Object(error), 'cause'), error]) {
    const code: unknown = Reflect.get(Object(candidate), 'code');
    if (typeof code === 'string') {
      return code;
    }
  }
  return undefined;
}

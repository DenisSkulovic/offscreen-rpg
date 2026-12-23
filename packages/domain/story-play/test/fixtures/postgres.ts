// Native disposable fixture for the Story Play native suites (WVW-07 T06b); same shape as the Stories one.
// Needs ONE disposable PostgreSQL superuser URL in DB_TEST_ADMIN_URL; never point it at a
// real instance. Each caller gets its own database, copied from a template that holds the real
// migration history, so test files run side by side. The exact `game_migrate` / `game_runtime`
// roles (migration 0001 asserts those names) and the template are shared by the callers on one
// instance: the first creates them, the last drops them, with what a killed run left behind. Roles
// this fixture did not mark are refused and never dropped. Every caller's URL names one database,
// since the lock that orders them is held there.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { REPO_ROOT } from './repo-root.js';
import {
  createMigrationService,
  type MigrationTarget,
} from '@offscreen/db/migrate';

export const REAL_HISTORY = resolve(
  REPO_ROOT,
  'packages/foundation/db/migrations',
);

export const MIGRATOR = 'game_migrate';
export const RUNTIME = 'game_runtime';
const ORDINARY =
  'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

export interface StoryPlayFixture {
  /** Runtime-role client, as the application uses it. */
  readonly runtime: Database['db'];
  /** Migrator-role connection string, for setup that the runtime may not do. */
  readonly migratorUrl: string;
  /** Runtime-role connection string, for raw privilege probes. */
  readonly runtimeUrl: string;
  cleanup(): Promise<void>;
}

function urlFor(admin: URL, user: string, password: string, database: string) {
  const url = new URL(admin.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
}

/** Marks the roles as this fixture's; roles without it belong to someone else and are refused. */
const MARK = 'offscreen disposable story-play tests';
/** One password for the shared roles of a disposable loopback instance. */
const PASSWORD = 'disposable';
const SETUP_LOCK = 7_140_926;
const PREFIX = 'sp_';

interface Instance {
  readonly admin: Client;
  readonly url: URL;
}

async function connectInstance(): Promise<Instance> {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  const url = new URL(raw);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    'admin URL must be loopback',
  );
  const admin = new Client({ connectionString: raw });
  await admin.connect();
  const [who] = (
    await admin.query<{ recovery: boolean; super: boolean }>(
      `SELECT pg_is_in_recovery() AS recovery,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS super`,
    )
  ).rows;
  assert.deepEqual([who?.recovery, who?.super], [false, true]);
  return { admin, url };
}

/** Runs `work` while no other caller creates or drops what the callers share. */
async function exclusively<T>(
  admin: Client,
  work: () => Promise<T>,
): Promise<T> {
  await admin.query('SELECT pg_advisory_lock($1)', [SETUP_LOCK]);
  try {
    return await work();
  } finally {
    await admin.query('SELECT pg_advisory_unlock($1)', [SETUP_LOCK]);
  }
}

/** The marks of the two roles that exist; undefined marks a role this fixture did not create. */
async function roleMarks(admin: Client): Promise<(string | undefined)[]> {
  const { rows } = await admin.query<{ mark: string | null }>(
    `SELECT shobj_description(oid, 'pg_authid') AS mark
       FROM pg_roles WHERE rolname = ANY($1)`,
    [[MIGRATOR, RUNTIME]],
  );
  return rows.map(({ mark }) => mark ?? undefined);
}

async function ensureRoles(admin: Client): Promise<void> {
  const marks = await roleMarks(admin);
  if (marks.length === 2 && marks.every((mark) => mark === MARK)) {
    return;
  }
  assert.equal(
    marks.length,
    0,
    'refusing preexisting game_migrate/game_runtime',
  );
  for (const role of [MIGRATOR, RUNTIME]) {
    await admin.query(`CREATE ROLE ${role} ${ORDINARY} PASSWORD '${PASSWORD}'`);
    await admin.query(`COMMENT ON ROLE ${role} IS '${MARK}'`);
  }
}

/** Database-level rights, which a copy of the template does not carry over. */
async function grantDatabase(admin: Client, db: string): Promise<void> {
  await admin.query(`REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT, CREATE ON DATABASE ${db} TO ${MIGRATOR}`);
  await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${RUNTIME}`);
}

/** Bootstrap-equivalent ownership and defaults, as the Usage ACL assertion requires. */
async function prepareSchema(instance: Instance, db: string): Promise<void> {
  const url = new URL(instance.url);
  url.pathname = `/${db}`;
  const owner = new Client({ connectionString: url.toString() });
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
}

/** Named by the content of the history, so an edited migration never meets an old template. */
function templateOf(history: string): string {
  const hash = createHash('sha256');
  const files = readdirSync(history, { recursive: true, encoding: 'utf8' });
  for (const file of files.filter((f) => /\.(sql|json)$/.test(f)).sort()) {
    hash.update(file).update(readFileSync(join(history, file)));
  }
  return `sptemplate_${hash.digest('hex').slice(0, 8)}`;
}

/** The migrated database every caller copies. Its mark is written last: without it, it is remade. */
async function ensureTemplate(
  instance: Instance,
  history: string,
): Promise<string> {
  const { admin, url } = instance;
  const template = templateOf(history);
  const { rowCount } = await admin.query(
    `SELECT 1 FROM pg_database
      WHERE datname = $1 AND shobj_description(oid, 'pg_database') = $2`,
    [template, MARK],
  );
  if (rowCount === 1) {
    return template;
  }
  await admin.query(`DROP DATABASE IF EXISTS ${template} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${template}`);
  await grantDatabase(admin, template);
  await prepareSchema(instance, template);
  const target: MigrationTarget = {
    connectionString: urlFor(url, MIGRATOR, PASSWORD, template),
    expectedDatabase: template,
    expectedRole: MIGRATOR,
  };
  await createMigrationService().applyMigrations(target, history);
  await admin.query(`COMMENT ON DATABASE ${template} IS '${MARK}'`);
  return template;
}

/**
 * Drops this caller's database and any whose caller is gone: a caller's own connection carries its
 * database's name. With the last caller the templates and the marked roles go too.
 */
async function release(admin: Client): Promise<void> {
  await admin.query(`SET application_name = 'story-play tests'`);
  const { rows } = await admin.query<{ datname: string; live: boolean }>(
    `SELECT d.datname, EXISTS (SELECT 1 FROM pg_stat_activity a
                                WHERE a.application_name = d.datname) AS live
       FROM pg_database d WHERE d.datname ~ '^(sp|sptemplate)_[0-9a-f]{8}$'`,
  );
  const last = !rows.some(({ live }) => live);
  for (const { datname, live } of rows) {
    if (!live && (last || datname.startsWith(PREFIX))) {
      await admin.query(`DROP DATABASE ${datname} WITH (FORCE)`);
    }
  }
  const marks = await roleMarks(admin);
  if (last && marks.length > 0 && marks.every((mark) => mark === MARK)) {
    await admin.query(`DROP ROLE ${RUNTIME}, ${MIGRATOR}`);
  }
}

export async function provision(
  history: string = REAL_HISTORY,
): Promise<StoryPlayFixture> {
  const instance = await connectInstance();
  const { admin, url } = instance;
  const db = `${PREFIX}${randomBytes(4).toString('hex')}`;
  let runtimeDb: Database | undefined;
  const cleanup = async () => {
    await runtimeDb?.close().catch(() => undefined);
    try {
      await exclusively(admin, () => release(admin));
    } finally {
      await admin.end();
    }
  };
  try {
    await exclusively(admin, async () => {
      await ensureRoles(admin);
      await admin.query(`SET application_name = '${db}'`);
      const template = await ensureTemplate(instance, history);
      await admin.query(`CREATE DATABASE ${db} TEMPLATE ${template}`);
      await grantDatabase(admin, db);
    });
    const runtimeUrl = urlFor(url, RUNTIME, PASSWORD, db);
    runtimeDb = createDatabase(
      readDatabaseConfig({ DATABASE_URL: runtimeUrl, DB_POOL_MAX: '8' }),
      () => undefined,
    );
    return {
      runtime: runtimeDb.db,
      migratorUrl: urlFor(url, MIGRATOR, PASSWORD, db),
      runtimeUrl,
      cleanup,
    };
  } catch (error) {
    // The first failure is the one to report.
    await cleanup().catch(() => undefined);
    throw error;
  }
}

// Native disposable fixture for the Usage custody integration suite. Source only: it is
// never imported by unit tests. Every mutation targets an owned, fresh, loopback PostgreSQL
// whose operator asserted ownership; it creates and removes only its own databases/roles.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from 'pg';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { applyMigrations, type MigrationTarget } from '@offscreen/db/migrate';

// build/test/fixtures -> package -> commerce -> packages -> repository root.
const REPO_ROOT = resolve(__dirname, '../../../../../..');
export const REAL_HISTORY = join(
  REPO_ROOT,
  'packages/foundation/db/migrations',
);
const INIT_SCRIPT = join(REPO_ROOT, 'infra/development/postgres-init.sh');
const LAB_GRANTS = join(
  REPO_ROOT,
  'infra/platform/postgres/test-app-grants.sql',
);

export const MIGRATOR = 'game_migrate';
export const RUNTIME = 'game_runtime';
export const FX_RUNTIME = 'usage_fx_runtime';
export const FX_OPERATOR = 'usage_fx_operator';
export const FX_OWNER = 'usage_fx_owner';
export const USAGE_TABLES = [
  'usage_account',
  'usage_admin_action',
  'usage_attempt',
  'usage_lane',
  'usage_observation',
  'usage_operation',
  'usage_policy_revision',
] as const;

const ORDINARY =
  'NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
const FOREIGN_NAMES = [
  'game',
  'lab',
  MIGRATOR,
  RUNTIME,
  FX_RUNTIME,
  FX_OPERATOR,
  FX_OWNER,
];

export interface AdminEnv {
  readonly url: URL;
  readonly password: string;
  readonly host: string;
  readonly port: string;
  readonly major: number;
}

/** Strict, explicit target description; refuses ambient or shared configuration. */
export function readAdminEnv(): {
  url: URL;
  password: string;
  host: string;
  port: string;
  expectedMajor: number;
} {
  assert.equal(
    process.env.USAGE_TEST_DISPOSABLE,
    '1',
    'USAGE_TEST_DISPOSABLE=1 is required (operator assertion)',
  );
  assert.equal(
    process.env.DATABASE_URL,
    undefined,
    'ambient DATABASE_URL must be unset',
  );
  const raw = process.env.USAGE_TEST_ADMIN_URL;
  assert.ok(raw, 'USAGE_TEST_ADMIN_URL is required');
  const url = new URL(raw);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname),
    'admin URL must be loopback',
  );
  assert.equal(
    decodeURIComponent(url.username),
    'postgres',
    'literal postgres admin login required',
  );
  assert.equal(
    decodeURIComponent(url.pathname.slice(1)),
    'postgres',
    'bootstrap postgres database required',
  );
  assert.equal(
    [...url.searchParams.keys()].length,
    0,
    'no URL option or role/database override allowed',
  );
  assert.notEqual(url.password, '');
  const expectedMajor = Number(process.env.USAGE_TEST_PG_MAJOR);
  assert.ok(
    [17, 18].includes(expectedMajor),
    'USAGE_TEST_PG_MAJOR must be 17 or 18',
  );
  return {
    url,
    password: decodeURIComponent(url.password),
    host: url.hostname,
    port: url.port || '5432',
    expectedMajor,
  };
}

export function urlFor(
  admin: { url: URL },
  user: string,
  password: string,
  database: string,
  params = '',
): string {
  const url = new URL(admin.url.toString());
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  url.search = params;
  return url.toString();
}

export async function withClient<T>(
  url: string,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export interface FixtureAdmin extends AdminEnv {
  readonly client: Client;
  close(): Promise<void>;
}

/** Connects and verifies identity, primary, engine and absence of every foreign object. */
export async function connectAdmin(): Promise<FixtureAdmin> {
  const env = readAdminEnv();
  const client = new Client({ connectionString: env.url.toString() });
  await client.connect();
  try {
    const who = (
      await client.query(
        `SELECT session_user AS su, current_user AS cu, current_database() AS db,
                pg_is_in_recovery() AS recovery, current_setting('server_version_num')::int AS ver,
                (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS super`,
      )
    ).rows[0];
    assert.deepEqual(
      [who.su, who.cu, who.db, who.recovery, who.super],
      ['postgres', 'postgres', 'postgres', false, true],
    );
    const major = Math.floor(who.ver / 10000);
    assert.equal(
      major,
      env.expectedMajor,
      'engine major differs from USAGE_TEST_PG_MAJOR',
    );
    const dbs = await client.query(
      `SELECT datname FROM pg_database WHERE datname NOT IN ('postgres','template0','template1')`,
    );
    assert.equal(
      dbs.rowCount,
      0,
      `refusing target with other databases: ${dbs.rows.map((r) => r.datname).join(',')}`,
    );
    const roles = await client.query(
      `SELECT rolname FROM pg_roles WHERE rolname <> 'postgres' AND rolname NOT LIKE 'pg\\_%'`,
    );
    assert.equal(
      roles.rowCount,
      0,
      `refusing target with foreign roles: ${roles.rows.map((r) => r.rolname).join(',')}`,
    );
    assert.equal(
      FOREIGN_NAMES.filter((n) => dbs.rows.some((r) => r.datname === n)).length,
      0,
    );
    return { ...env, major, client, close: () => client.end() };
  } catch (error) {
    await client.end();
    throw error;
  }
}

export type ProfileKind = 'dev' | 'lab';

export interface Profile {
  readonly kind: ProfileKind;
  readonly db: string;
  readonly admin: FixtureAdmin;
  readonly passwords: {
    migrator: string;
    runtime: string;
    fxRuntime: string;
    fxOperator: string;
    fxOwner: string;
  };
  readonly target: MigrationTarget;
  /** Connection URL for any exact fixture login. */
  urlOf(role: string, params?: string): string;
  /** Application-style Drizzle client for a login; closed by cleanup. */
  open(role: string, name: string, max?: number): Database;
  /** Applies the actual full real history with the exact migrator. */
  migrate(folder?: string): Promise<void>;
  /** After migration: synthetic least-privilege grants, as S2 specifies. */
  grantSynthetic(): Promise<void>;
  cleanup(): Promise<void>;
}

function runProcess(
  command: string,
  args: string[],
  env: Record<string, string>,
): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      env: { PATH: process.env.PATH ?? '', ...env },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString().slice(0, 400);
    });
    child.on('error', fail);
    child.on('close', (code) =>
      code === 0
        ? done()
        : fail(
            new Error(
              `${command} exited ${code}: ${stderr.replace(/password[^\s]*/gi, '***')}`,
            ),
          ),
    );
  });
}

const secret = () => randomBytes(12).toString('hex');

/** Fresh own database and roles using the actual bootstrap/default scripts. Serial use only. */
export async function provision(
  admin: FixtureAdmin,
  kind: ProfileKind,
): Promise<Profile> {
  const { client } = admin;
  assert.ok(
    existsSync(INIT_SCRIPT) && existsSync(LAB_GRANTS),
    'real bootstrap files not found',
  );
  assert.match(readFileSync(INIT_SCRIPT, 'utf8'), /CREATE ROLE game_migrate/);
  assert.match(readFileSync(LAB_GRANTS, 'utf8'), /database lab as postgres/);
  const taken = await client.query(
    `SELECT rolname FROM pg_roles WHERE rolname = ANY($1)`,
    [FOREIGN_NAMES],
  );
  assert.equal(taken.rowCount, 0, 'refusing preexisting fixture roles');
  const ownedDb = kind === 'dev' ? 'game' : 'lab';
  const taken2 = await client.query(
    `SELECT 1 FROM pg_database WHERE datname = $1`,
    [ownedDb],
  );
  assert.equal(taken2.rowCount, 0, 'refusing preexisting database');
  const before = (
    await client.query(
      `SELECT datname, datacl IS NULL AS dflt FROM pg_database WHERE datname IN ('postgres','template1')`,
    )
  ).rows;
  const passwords = {
    migrator: secret(),
    runtime: secret(),
    fxRuntime: secret(),
    fxOperator: secret(),
    fxOwner: secret(),
  };
  const mine = { db: false, roles: [] as string[] };
  const pools: Database[] = [];
  const dirs: string[] = [];
  const profile: Profile = {
    kind,
    db: ownedDb,
    admin,
    passwords,
    target: {
      connectionString: urlFor(admin, MIGRATOR, passwords.migrator, ownedDb),
      expectedDatabase: ownedDb,
      expectedRole: MIGRATOR,
    },
    urlOf(role, params = '') {
      const pw = {
        [MIGRATOR]: passwords.migrator,
        [RUNTIME]: passwords.runtime,
        [FX_RUNTIME]: passwords.fxRuntime,
        [FX_OPERATOR]: passwords.fxOperator,
        [FX_OWNER]: passwords.fxOwner,
      }[role];
      assert.ok(pw, `unknown fixture role ${role}`);
      return urlFor(admin, role, pw, ownedDb, params);
    },
    open(role, name, max = 3) {
      const database = createDatabase(
        readDatabaseConfig({
          DATABASE_URL: profile.urlOf(role, `?application_name=${name}`),
          DB_POOL_MAX: String(max),
        }),
        () => {},
      );
      pools.push(database);
      return database;
    },
    async migrate(folder = REAL_HISTORY) {
      await applyMigrations(profile.target, folder);
    },
    async grantSynthetic() {
      await withClient(profile.urlOf(MIGRATOR), async (c) => {
        const ro = FX_RUNTIME;
        const op = FX_OPERATOR;
        await c.query(`GRANT USAGE ON SCHEMA public TO ${ro}, ${op}`);
        await c.query(
          `GRANT SELECT ON ${USAGE_TABLES.join(', ')} TO ${ro}, ${op}`,
        );
        await c.query(
          `GRANT INSERT ON usage_operation, usage_attempt, usage_observation TO ${ro}`,
        );
        await c.query(
          `GRANT UPDATE (closed_to_new_at, close_reason, close_digest) ON usage_operation TO ${ro}, ${op}`,
        );
        const attemptCols =
          'state, effect_issuer, billing_namespace, provider_effect_id, actual_usd, final_observation_id, release_observation_id, finalized_at';
        await c.query(
          `GRANT UPDATE (${attemptCols}, permit_expires_at, dispatch_committed_at) ON usage_attempt TO ${ro}`,
        );
        await c.query(
          `GRANT UPDATE (${attemptCols}) ON usage_attempt TO ${op}`,
        );
        await c.query(
          `GRANT INSERT ON usage_lane, usage_account, usage_policy_revision, usage_observation, usage_admin_action TO ${op}`,
        );
        await c.query(
          `GRANT UPDATE (mode, revision, last_resume_revision, route_approvals, changed_at) ON usage_lane TO ${op}`,
        );
        await c.query(
          `GRANT UPDATE (enabled, revision) ON usage_account TO ${op}`,
        );
      });
    },
    async cleanup() {
      for (const pool of pools) {
        await pool.close().catch(() => undefined);
      }
      for (const dir of dirs) {
        rmSync(dir, { recursive: true, force: true });
      }
      // Only objects this call created; never a preexisting resource.
      if (mine.db) {
        await client.query(`DROP DATABASE IF EXISTS ${ownedDb} WITH (FORCE)`);
      }
      for (const role of mine.roles.reverse()) {
        await client.query(`DROP ROLE IF EXISTS ${role}`);
      }
      for (const row of before) {
        if (row.dflt) {
          await client.query(
            `GRANT CONNECT, TEMPORARY ON DATABASE ${row.datname} TO PUBLIC`,
          );
        }
      }
    },
  };
  profileDirs.set(profile, dirs);
  try {
    const roleSql = (name: string, pw: string, extra = '') =>
      client.query(
        `CREATE ROLE ${name} LOGIN ${ORDINARY} ${extra} PASSWORD '${pw}'`,
      );
    if (kind === 'dev') {
      await client.query(`CREATE DATABASE game`);
      mine.db = true;
      // Roles are created by the actual bootstrap script; track them for removal.
      mine.roles.push(MIGRATOR, RUNTIME);
      await runProcess('bash', [INIT_SCRIPT], {
        PGHOST: admin.host,
        PGPORT: admin.port,
        PGPASSWORD: admin.password,
        POSTGRES_USER: 'postgres',
        POSTGRES_PASSWORD: admin.password,
        GAME_MIGRATE_PASSWORD: passwords.migrator,
        GAME_RUNTIME_PASSWORD: passwords.runtime,
      });
    } else {
      await client.query(`CREATE ROLE lab NOLOGIN ${ORDINARY}`);
      mine.roles.push('lab');
      await roleSql(MIGRATOR, passwords.migrator);
      mine.roles.push(MIGRATOR);
      await roleSql(RUNTIME, passwords.runtime);
      mine.roles.push(RUNTIME);
      await client.query(`CREATE DATABASE lab OWNER lab`);
      mine.db = true;
      await runProcess(
        'psql',
        [
          '-X',
          '--no-password',
          '-v',
          'ON_ERROR_STOP=1',
          '--username',
          'postgres',
          '--dbname',
          'lab',
          '-f',
          LAB_GRANTS,
        ],
        {
          PGHOST: admin.host,
          PGPORT: admin.port,
          PGPASSWORD: admin.password,
        },
      );
    }
    for (const [name, pw] of [
      [FX_RUNTIME, passwords.fxRuntime],
      [FX_OPERATOR, passwords.fxOperator],
      [FX_OWNER, passwords.fxOwner],
    ] as const) {
      await roleSql(name, pw);
      mine.roles.push(name);
      await client.query(`GRANT CONNECT ON DATABASE ${ownedDb} TO ${name}`);
    }
    await assertExactRoles(client);
    return profile;
  } catch (error) {
    await profile.cleanup();
    throw error;
  }
}

const profileDirs = new WeakMap<Profile, string[]>();

/** Owned temp directory removed by the profile cleanup. */
export function ownedTempDir(profile: Profile, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  profileDirs.get(profile)?.push(dir);
  return dir;
}

/** Real game roles are ordinary LOGIN roles without memberships; checked after bootstrap. */
export async function assertExactRoles(client: Client): Promise<void> {
  const rows = (
    await client.query(
      `SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
         FROM pg_roles WHERE rolname IN ('${MIGRATOR}','${RUNTIME}') ORDER BY 1`,
    )
  ).rows;
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.deepEqual(
      [
        row.rolcanlogin,
        row.rolsuper,
        row.rolcreatedb,
        row.rolcreaterole,
        row.rolreplication,
        row.rolbypassrls,
      ],
      [true, false, false, false, false, false],
    );
  }
  const members = await client.query(
    `SELECT 1 FROM pg_auth_members WHERE member IN (SELECT oid FROM pg_roles WHERE rolname IN ('${MIGRATOR}','${RUNTIME}'))
        OR roleid IN (SELECT oid FROM pg_roles WHERE rolname IN ('${MIGRATOR}','${RUNTIME}'))`,
  );
  assert.equal(members.rowCount, 0);
}

/** Owned scratch history copied through an inclusive migration tag (journal + SQL files). */
export function migrationHistoryThrough(
  profile: Profile,
  lastTag: string,
): string {
  const dir = ownedTempDir(profile, 'usage-through-');
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(
    readFileSync(join(REAL_HISTORY, 'meta/_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string }> };
  const lastIdx = journal.entries.findIndex((entry) => entry.tag === lastTag);
  assert.ok(lastIdx >= 0, `missing migration tag ${lastTag}`);
  const entries = journal.entries.slice(0, lastIdx + 1);
  for (const entry of entries) {
    cpSync(
      join(REAL_HISTORY, `${entry.tag}.sql`),
      join(dir, `${entry.tag}.sql`),
    );
  }
  journal.entries = entries;
  writeFileSync(
    join(dir, 'meta/_journal.json'),
    JSON.stringify(journal, null, 2),
  );
  return dir;
}

/** Owned scratch history: only 0000 plus journal truncated to the exact first entry. */
export function seedPrefixHistory(profile: Profile): string {
  const dir = ownedTempDir(profile, 'usage-prefix-');
  mkdirSync(join(dir, 'meta'));
  cpSync(join(REAL_HISTORY, '0000_initial.sql'), join(dir, '0000_initial.sql'));
  const journal = JSON.parse(
    readFileSync(join(REAL_HISTORY, 'meta/_journal.json'), 'utf8'),
  );
  assert.equal(journal.entries[0].tag, '0000_initial');
  journal.entries = journal.entries.slice(0, 1);
  writeFileSync(
    join(dir, 'meta/_journal.json'),
    JSON.stringify(journal, null, 2),
  );
  return dir;
}

/** Owned scratch history = real history plus a caller-supplied extra migration. */
export function scratchHistory(
  profile: Profile,
  extraTag: string,
  extraSql: string,
  base: 'prefix' | 'real' = 'prefix',
): string {
  const dir =
    base === 'prefix'
      ? seedPrefixHistory(profile)
      : ownedTempDir(profile, 'usage-scratch-');
  if (base === 'real') {
    cpSync(REAL_HISTORY, dir, { recursive: true });
  }
  const journalPath = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  journal.entries.push({
    idx: journal.entries.length,
    version: '7',
    when: 1796413435417 + journal.entries.length,
    tag: extraTag,
    breakpoints: true,
  });
  writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  writeFileSync(join(dir, `${extraTag}.sql`), extraSql);
  return dir;
}

/** The real 0001 CREATE statements without its ACL tail (for the negative control). */
export function createStatementsOnly(): string {
  const full = readFileSync(
    join(REAL_HISTORY, '0001_provider_expense_custody.sql'),
    'utf8',
  );
  const cut = full.search(/REVOKE\s/i);
  const doBlock = full.search(/DO\s+\$usage_acl\$/);
  const end = [cut, doBlock]
    .filter((i) => i >= 0)
    .reduce((a, b) => Math.min(a, b), full.length);
  return full.slice(0, end).replace(/--> statement-breakpoint\s*$/, '');
}

/** Polls an observed database state with a bound (barrier, never a timing guess). */
export async function waitFor(
  check: () => Promise<boolean>,
  what: string,
  ms = 8000,
): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`timed out waiting for ${what}`);
}

/** True when a backend with this application_name waits on a lock. */
export async function isBlocked(
  admin: FixtureAdmin,
  applicationName: string,
): Promise<boolean> {
  const r = await admin.client.query(
    `SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock' AND state = 'active'`,
    [applicationName],
  );
  return (r.rowCount ?? 0) > 0;
}

export const waitBlocked = (admin: FixtureAdmin, name: string) =>
  waitFor(() => isBlocked(admin, name), `${name} blocked`);

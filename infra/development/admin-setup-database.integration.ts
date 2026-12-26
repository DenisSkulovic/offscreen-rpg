// Local Admin setup (`pnpm dev:admin setup`) against a real PostgreSQL: the functions of
// admin-setup.ts, never the launcher. Needs Docker and the built db, AuthN and Admin packages.
// It starts its own server, initialized by postgres-init.sh like a checkout's, so it also proves that
// script: both create server-wide roles, which a shared test server cannot lend to one suite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { createMigrationService } from '../../packages/foundation/db/dist/src/migrations/index.js';
import { LocalSetupDatabase } from './admin-setup-database.ts';
import type { Psql } from './admin-setup-database.ts';
import { setupAdmin } from './admin-setup.ts';
import { readAdminProfile } from './config/admin-profile.ts';
import { setup } from './config/host.ts';
import { readRole } from './config/role.ts';
import { freePort } from './tests/free-port.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '../..');
const EMAIL = 'operator@example.test';
const USER = 'operator-user-1';
const ROLE = 'game_admin_allowance';
const { image: IMAGE } = z
  .object({ services: z.object({ postgres: z.object({ image: z.string() }) }) })
  .parse(parse(readFileSync(join(REPO, 'compose.yaml'), 'utf8')))
  .services.postgres;

let root: string;
let container: string | undefined;
let database: LocalSetupDatabase;

const docker = (args: readonly string[], input?: string): string =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    input,
  });

/** psql in the server's container as the bootstrap superuser, as setup runs it. */
const psql = (args: readonly string[], input?: string): string =>
  docker(
    [
      ...['exec', '-i', String(container), 'psql', '-X', '-q', '-t', '-A'],
      ...['--set=ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'game'],
      ...args,
    ],
    input,
  );

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'admin-setup-db-'));
  const port = await freePort();
  setup(root, {
    context: 'default',
    webPort: port === '3101' ? '3103' : '3101',
    apiPort: port === '3102' ? '3104' : '3102',
    postgresPort: port,
  });
  const passwords = readRole(root, 'postgres');
  container = `admin-setup-test-${String(process.pid)}-${port}`;
  // Values as arguments and the script on stdin, not inherited variables and a mount: on WSL the
  // Docker client may be the Windows one, which passes neither. All are throwaway.
  const variables = Object.entries({
    ...passwords,
    POSTGRES_USER: 'postgres',
  }).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  docker([
    ...['run', '-d', '--name', container, '-p', `127.0.0.1:${port}:5432`],
    ...['--tmpfs', '/var/lib/postgresql', '-e', 'POSTGRES_DB=game'],
    ...['-e', 'POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 --no-sync'],
    ...variables,
    IMAGE,
    ...['-c', 'fsync=off'],
  ]);
  // Over TCP: during its first start the server listens on its socket only.
  docker([
    ...['exec', container, 'timeout', '30', 'sh', '-c'],
    'until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 0.1; done',
  ]);
  docker(
    ['exec', '-i', ...variables, container, 'bash', '-s'],
    readFileSync(join(HERE, 'postgres-init.sh'), 'utf8'),
  );
  const migrate = readRole(root, 'migrate');
  await createMigrationService().applyMigrations(
    {
      connectionString: migrate.DATABASE_URL,
      expectedDatabase: migrate.DB_MIGRATE_EXPECTED_DATABASE,
      expectedRole: migrate.DB_MIGRATE_EXPECTED_ROLE,
    },
    join(REPO, 'packages/foundation/db/migrations'),
  );
  psql(
    [],
    `INSERT INTO "user" (id, name, email) VALUES ('${USER}', 'Operator', '${EMAIL}');`,
  );
  const superuser: Psql = psql;
  database = new LocalSetupDatabase(root, { psql: superuser });
}, 60_000);

afterAll(() => {
  if (container !== undefined) {
    docker(['rm', '-f', '-v', container]);
  }
  rmSync(root, { recursive: true, force: true });
});

const profilePath = () => join(root, '.env.admin');
const roleExists = () =>
  psql([
    '-c',
    `SELECT count(*) FROM pg_roles WHERE rolname = '${ROLE}'`,
  ]).trim();
const removeProfile = () => {
  rmSync(profilePath(), { force: true });
};
const removeRole = () => {
  psql([], `DROP OWNED BY ${ROLE}; DROP ROLE ${ROLE};`);
};
const run = () => setupAdmin(root, EMAIL, database);
/** The stored password logs in, with exactly the rights the Admin API requires at startup. */
const loginPasses = () =>
  database.checkAdminLogin(readAdminProfile(root, 'active').databaseUrl);

// Each case starts where Admin was never set up.
beforeEach(() => {
  removeProfile();
  if (roleExists() === '1') {
    removeRole();
  }
});

test('DEV-9 first start creates separate migration and runtime roles without special rights', () => {
  const roles = psql([
    '-c',
    `SELECT rolname, rolcanlogin, rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls,
            pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE nspname = 'public')) = rolname
       FROM pg_roles WHERE rolname LIKE 'game\\_%' ORDER BY rolname`,
  ]);
  // Name, may log in, has a special right, owns the application schema.
  assert.deepEqual(roles.trim().split('\n'), [
    'game_migrate|t|f|t',
    'game_runtime|t|f|f',
  ]);
});

test('DEV-37 the runtime role takes sequence values and creates nothing', () => {
  const rights = psql([
    '-c',
    `SELECT has_sequence_privilege('game_runtime', seq, 'USAGE'), has_sequence_privilege('game_runtime', seq, 'UPDATE'),
            has_database_privilege('game_runtime', 'game', 'TEMPORARY'), has_database_privilege('game_runtime', 'game', 'CREATE'),
            has_schema_privilege('game_runtime', 'public', 'CREATE')
       FROM (VALUES ('public.story_tool_call_sequence_seq')) AS sequences (seq)`,
  ]);
  // Takes the next value, sets one, creates a temporary table, a schema, a table.
  assert.equal(rights.trim(), 't|f|f|f|f');
});

test('DEV-34 first start refuses two logins with one password, and changes nothing', () => {
  const same = ['POSTGRES', 'GAME_MIGRATE', 'GAME_RUNTIME'].flatMap((name) => [
    '-e',
    `${name}_PASSWORD=same`,
  ]);
  assert.throws(
    () =>
      docker(
        ['exec', '-i', ...same, String(container), 'bash', '-s'],
        readFileSync(join(HERE, 'postgres-init.sh'), 'utf8'),
      ),
    /the three passwords must be distinct/,
  );
});

test('AD-4 an unknown e-mail is refused, and nothing is created', async () => {
  await assert.rejects(
    setupAdmin(root, 'nobody@example.test', database),
    /sign up first/,
  );
  assert.equal(roleExists(), '0');
  assert.ok(!existsSync(profilePath()));
});

test('AD-4 a first setup creates a login the API accepts', async () => {
  assert.equal((await run()).renewed, false);
  assert.equal(readAdminProfile(root, 'active').userId, USER);
  await loginPasses();
});

test('AD-4 a second setup renews the same profile', async () => {
  await run();
  const first = readAdminProfile(root, 'active');
  assert.equal((await run()).renewed, true);
  const renewed = readAdminProfile(root, 'active');
  assert.deepEqual(renewed, { ...first, expiresAt: renewed.expiresAt });
  assert.ok(renewed.expiresAt > first.expiresAt);
});

test('DEV-20 a second setup restores a revoked column grant', async () => {
  await run();
  psql([], `REVOKE SELECT (created_at) ON usage_account FROM ${ROLE};`);
  await assert.rejects(
    loginPasses(),
    /missing: \[column public\.usage_account\.created_at SELECT\]/,
  );
  await run();
  await loginPasses();
});

test('AD-4 a lost profile is refused, and setup works once the role is removed', async () => {
  await run();
  removeProfile();
  await assert.rejects(run(), /no Admin profile for it/);
  assert.ok(!existsSync(profilePath()), 'a refused setup writes no profile');
  removeRole();
  assert.equal((await run()).renewed, false);
  await loginPasses();
});

test('AD-4 a lost role is refused, and setup works once the profile is removed', async () => {
  await run();
  removeRole();
  await assert.rejects(run(), /role does not/);
  assert.equal(roleExists(), '0', 'a refused setup creates no role');
  removeProfile();
  assert.equal((await run()).renewed, false);
  await loginPasses();
});

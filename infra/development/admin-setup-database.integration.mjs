// Local Admin setup (`pnpm dev:admin setup`) against a real PostgreSQL: the functions of
// admin-setup.mjs, never the launcher. Needs Docker and the built db, AuthN and Admin packages.
// It starts its own server, initialized by postgres-init.sh like a checkout's: setup creates and
// changes server-wide roles, which a shared test server cannot lend to one suite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';

import { localDatabase, setupAdmin } from './admin-setup.mjs';
import { readAdminProfile } from './config/admin-profile.mjs';
import { setup } from './config/host.mjs';
import { readRole } from './config/role.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '../..');
const EMAIL = 'operator@example.test';
const USER = 'operator-user-1';
const ROLE = 'game_admin_allowance';
const IMAGE = parse(readFileSync(join(REPO, 'compose.yaml'), 'utf8')).services
  .postgres.image;

let root;
let container;
let database;

const docker = (args, options) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...options,
  });

/** psql in the server's container as the bootstrap superuser, as setup runs it. */
const psql = (args, input) =>
  docker(
    [
      ...['exec', '-i', container, 'psql', '-X', '-q', '-t', '-A'],
      ...['--set=ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'game'],
      ...args,
    ],
    { input },
  );

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'admin-setup-db-'));
  const port = await freePort();
  setup(root, {
    context: 'default',
    webPort: port === 3101 ? '3103' : '3101',
    apiPort: port === 3102 ? '3104' : '3102',
    postgresPort: String(port),
  });
  // Setup loads the built packages from the checkout it works on.
  symlinkSync(join(REPO, 'packages'), join(root, 'packages'));
  const passwords = readRole(root, 'postgres');
  container = `admin-setup-test-${process.pid}-${port}`;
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
  docker(['exec', '-i', ...variables, container, 'bash', '-s'], {
    input: readFileSync(join(HERE, 'postgres-init.sh'), 'utf8'),
  });
  const { createMigrationService } = await import(
    pathToFileURL(
      join(REPO, 'packages/foundation/db/dist/src/migrations/index.js'),
    ).href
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
  database = localDatabase(root, { psql });
});

after(() => {
  if (container) docker(['rm', '-f', '-v', container]);
  if (root) rmSync(root, { recursive: true, force: true });
});

const profilePath = () => join(root, '.env.admin');
const roleExists = () =>
  psql([
    '-c',
    `SELECT count(*) FROM pg_roles WHERE rolname = '${ROLE}'`,
  ]).trim();
const removeRole = () => psql([], `DROP OWNED BY ${ROLE}; DROP ROLE ${ROLE};`);
const run = () => setupAdmin(root, EMAIL, database);
/** The stored password logs in, with exactly the rights the Admin API requires at startup. */
const loginPasses = () =>
  database.checkAdminLogin(readAdminProfile(root, 'active').databaseUrl);

test('AD-4 an unknown e-mail is refused, and a first setup creates a login the API accepts', async () => {
  await assert.rejects(
    setupAdmin(root, 'nobody@example.test', database),
    /sign up first/,
  );
  assert.equal(roleExists(), '0');
  assert.ok(!existsSync(profilePath()));

  assert.equal((await run()).renewed, false);
  assert.equal(readAdminProfile(root, 'active').userId, USER);
  await loginPasses();
});

test('DEV-20 a second setup renews and restores a revoked column grant', async () => {
  const first = readAdminProfile(root, 'active');
  psql([], `REVOKE SELECT (created_at) ON usage_account FROM ${ROLE};`);
  await assert.rejects(
    loginPasses(),
    /missing: \[column public\.usage_account\.created_at SELECT\]/,
  );

  assert.equal((await run()).renewed, true);
  await loginPasses();
  const renewed = readAdminProfile(root, 'active');
  assert.deepEqual(renewed, { ...first, expiresAt: renewed.expiresAt });
  assert.ok(renewed.expiresAt > first.expiresAt);
});

test('AD-4 a profile or role lost on its own is refused, and setup works once the leftover is removed', async () => {
  const aside = join(root, '.env.admin.old');

  // The role is there, the profile is not.
  renameSync(profilePath(), aside);
  await assert.rejects(run(), /no Admin profile for it/);
  assert.ok(!existsSync(profilePath()), 'a refused setup writes no profile');
  removeRole();
  assert.equal((await run()).renewed, false);
  await loginPasses();

  // The profile is there, the role is not.
  removeRole();
  await assert.rejects(run(), /role does not/);
  assert.equal(roleExists(), '0', 'a refused setup creates no role');
  renameSync(profilePath(), aside);
  assert.equal((await run()).renewed, false);
  await loginPasses();
});

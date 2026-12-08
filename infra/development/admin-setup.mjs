// `pnpm dev:admin setup <email> | disable`: turns local account administration on or off for one
// already signed-up user of this checkout. Setup creates the narrow `game_admin_allowance` database
// login once (grants: admin-allowance-grants.sql) and writes the private `.env.admin`; running it again
// renews the expiry. It never changes funding, and it never repairs, adopts or recreates a role.
// scripts/dev-actions.sh checks that the database is this checkout's own before running `setup`.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ADMIN_DATABASE_ROLE,
  DATABASE,
  adminDatabaseUrl,
  assertAdminUserId,
  createAdminProfile,
  findAdminProfile,
  moveAdminProfile,
  readAdminProfile,
  readRole,
  replaceAdminProfile,
} from './config.mjs';

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const ROLE = ADMIN_DATABASE_ROLE;
const GRANTS_FILE = new URL('./admin-allowance-grants.sql', import.meta.url);
const SEE_README = 'see "Local Admin access" in infra/development/README.md';

/** Creates or renews this checkout's Admin profile. `database` is `localDatabase(root)`. */
export async function setupAdmin(root, email, database, now = new Date()) {
  const state = findAdminProfile(root);
  const profile = state && readAdminProfile(root, state);

  await database.checkMigrated();
  const userId = await database.findUserIdByEmail(email);
  if (!userId)
    throw new Error('no signed-up user has that email; sign up first');
  assertAdminUserId(userId);
  const expiresAt = new Date(now.getTime() + LIFETIME_MS).toISOString();
  const roleExists = await database.adminRoleExists();

  if (profile) {
    if (profile.userId !== userId)
      throw new Error(
        `the existing Admin profile belongs to another user; nothing was changed; ${SEE_README}`,
      );
    if (!roleExists)
      throw new Error(
        `the Admin profile exists but the ${ROLE} database role does not; ${SEE_README}`,
      );
    await database.checkAdminLogin(profile.databaseUrl);
    // Same user, designation and password; only the expiry moves.
    replaceAdminProfile(root, state, { ...profile, expiresAt });
    if (state === 'disabled') moveAdminProfile(root, 'disabled', 'active');
    return { renewed: true, expiresAt };
  }

  if (roleExists)
    throw new Error(
      `the ${ROLE} database role exists but this checkout has no Admin profile for it; ${SEE_README}`,
    );
  const password = randomBytes(32).toString('base64url');
  const databaseUrl = adminDatabaseUrl(root, password);
  await database.createAdminRole(password);
  await database.checkAdminLogin(databaseUrl);
  createAdminProfile(root, {
    userId,
    designationId: randomUUID(),
    expiresAt,
    databaseUrl,
  });
  return { renewed: false, expiresAt };
}

/** Keeps the profile under another name; the database role and all data stay. */
export function disableAdmin(root) {
  const state = findAdminProfile(root);
  if (!state) throw new Error('local Admin access was never set up here');
  readAdminProfile(root, state);
  if (state === 'active') moveAdminProfile(root, 'active', 'disabled');
}

/** Runs psql inside this checkout's PostgreSQL container as the bootstrap superuser. */
function containerPsql(root) {
  return (args, input) => {
    const compose = readRole(root, 'compose');
    const result = spawnSync(
      'docker',
      [
        ...['--context', compose.DOCKER_CONTEXT, 'compose'],
        ...['--project-name', compose.COMPOSE_PROJECT_NAME],
        ...['--project-directory', root],
        ...['--env-file', join(root, '.env.compose')],
        ...['-f', join(root, 'compose.yaml')],
        ...['exec', '-T', 'postgres', 'psql', '-X', '-q'],
        ...['--set=ON_ERROR_STOP=1', '-U', 'postgres', '-d', DATABASE],
        // Errors print the SQLSTATE only, never the failing statement.
        '--set=VERBOSITY=sqlstate',
        ...args,
      ],
      { input, stdio: ['pipe', 'ignore', 'inherit'] },
    );
    if (result.status !== 0)
      throw new Error(
        `creating the ${ROLE} role failed and may be half done; ${SEE_README}`,
      );
  };
}

async function connectWithPg(root, connectionString) {
  const { Client } = createRequire(
    join(root, 'packages/foundation/db/package.json'),
  )('pg');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
  });
  await client.connect();
  return client;
}

async function findUserIdWithAuthn(root, databaseUrl, email) {
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const { createDatabase, readDatabaseConfig } = await load(
    'packages/foundation/db/dist/src/index.js',
  );
  const { findLocalAdminUserIdByEmail } = await load(
    'packages/platform/authn/dist/src/index.js',
  );
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: databaseUrl, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  try {
    return await findLocalAdminUserIdByEmail(database.db, email);
  } finally {
    await database.close();
  }
}

/* The same two checks the Admin API runs at startup, from the built Admin package. */
const adminPackage = (root) =>
  import(
    pathToFileURL(join(root, 'packages/domain/admin/dist/src/index.js')).href
  );
async function compareWithAdminPackage(root, query, grantSql) {
  const { compareAllowanceRights } = await adminPackage(root);
  return compareAllowanceRights(query, grantSql);
}
async function findRuntimeProblemsWithAdminPackage(root, query) {
  const { findRuntimeLoginProblems } = await adminPackage(root);
  return findRuntimeLoginProblems(query);
}

/**
 * Database errors can carry SQL, bound values and the email, so only the step and the
 * error code are shown. Our own messages have neither a code nor a cause.
 */
export function safeMessage(error) {
  const code = error.code ?? error.cause?.code;
  if (code === undefined && error.cause === undefined) return error.message;
  return `a database, file or process step failed (${/^\w{1,32}$/.test(code) ? code : 'no code'})`;
}

/**
 * The database work of setup. Reads use the ordinary API login; only role creation uses the
 * bootstrap superuser, which never leaves the container. Tests replace the `io` functions.
 */
export function localDatabase(root, io = {}) {
  const {
    psql = containerPsql(root),
    connect = (url) => connectWithPg(root, url),
    findUserId = findUserIdWithAuthn,
    compareRights = compareWithAdminPackage,
    findRuntimeProblems = findRuntimeProblemsWithAdminPackage,
  } = io;
  const runtimeUrl = () => readRole(root, 'api').DATABASE_URL;
  const query = async (url, text) => {
    const client = await connect(url);
    try {
      return (await client.query(text)).rows;
    } finally {
      await client.end();
    }
  };

  return {
    /** The audit table is there, and the ordinary API login is not more than it should be. */
    async checkMigrated() {
      const problems = await findRuntimeProblems(root, (text) =>
        query(runtimeUrl(), text),
      );
      if (problems.length > 0)
        throw new Error(
          `the API database login is not as expected: ${problems.join('; ')}`,
        );
    },

    findUserIdByEmail: (email) => findUserId(root, runtimeUrl(), email),

    async adminRoleExists() {
      const rows = await query(
        runtimeUrl(),
        `SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}'`,
      );
      return rows.length > 0;
    },

    /** The login stays disabled until the role, its grants and its password are all in place. */
    async createAdminRole(password) {
      psql(
        [],
        `BEGIN;
CREATE ROLE ${ROLE} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
${readFileSync(GRANTS_FILE, 'utf8')}
COMMIT;
`,
      );
      // psql hashes the password before sending it; it arrives on stdin, never in argv.
      psql(['-c', `\\password ${ROLE}`], `${password}\n${password}\n`);
      psql([], `ALTER ROLE ${ROLE} LOGIN;\n`);
    },

    /** Logs in with the stored password and requires exactly the expected rights. */
    async checkAdminLogin(url) {
      const { unexpected, missing } = await compareRights(
        root,
        (text) => query(url, text),
        readFileSync(GRANTS_FILE, 'utf8'),
      );
      if (unexpected.length > 0 || missing.length > 0)
        throw new Error(
          `the ${ROLE} login does not have exactly the expected rights; unexpected: [${unexpected.join('; ')}] missing: [${missing.join('; ')}]; ${SEE_README}`,
        );
    },
  };
}

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'setup' && args.length === 1) {
      const { renewed, expiresAt } = await setupAdmin(
        root,
        args[0],
        localDatabase(root),
      );
      console.log(
        `Local Admin access ${renewed ? 'renewed' : 'set up'} until ${expiresAt}. Restart \`pnpm dev\` (or \`pnpm dev:scripted\`) to use it.`,
      );
    } else if (command === 'disable' && args.length === 0) {
      disableAdmin(root);
      console.log(
        'Local Admin access disabled. An API that is already running keeps it until you restart it.',
      );
    } else {
      throw new Error('usage: admin-setup.mjs setup <email> | disable');
    }
  } catch (error) {
    console.error(`dev admin: ${safeMessage(error)}`);
    process.exit(1);
  }
}

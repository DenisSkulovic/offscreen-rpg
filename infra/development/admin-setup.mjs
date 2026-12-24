// `pnpm dev:admin setup <email> | disable`: turns local account administration on or off for one
// already signed-up user of this checkout. Setup creates the narrow `game_admin_allowance` database
// login once (grants: admin-allowance-grants.sql) and writes the private `.env.admin`; running it again
// applies the grant file to that login again and renews the expiry. It never changes funding, and it
// never adopts or recreates a role.
// scripts/dev-actions.sh checks that the database is this checkout's own before running `setup`.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ADMIN_DATABASE_ROLE,
  adminDatabaseUrl,
  assertAdminUserId,
  createAdminProfile,
  findAdminProfile,
  moveAdminProfile,
  readAdminProfile,
  replaceAdminProfile,
} from './config/admin-profile.mjs';
import { DATABASE } from './config/checkout.mjs';
import { readRole } from './config/role.mjs';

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
    await database.applyAdminGrants();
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
    if (result.status !== 0) throw new Error('psql failed');
  };
}

/* The built packages setup needs: the database client, AuthN and Admin's two login checks. */
async function loadPackages(root) {
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const [db, authn, admin] = await Promise.all([
    load('packages/foundation/db/dist/src/index.js'),
    load('packages/platform/authn/dist/src/index.js'),
    load('packages/domain/admin/dist/src/index.js'),
  ]);
  const { localSetup } = admin.createAdminLoginServices();
  return { db, authn, admin: { ...admin, localSetup } };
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
 * bootstrap superuser, which never leaves the container. Tests replace `psql` and `packages`.
 */
export function localDatabase(root, io = {}) {
  const { psql = containerPsql(root) } = io;
  let loaded;
  const packages = () => (loaded ??= io.packages ?? loadPackages(root));
  const grantSql = () => readFileSync(GRANTS_FILE, 'utf8');
  /** Opens one connection as `url`, runs `work` with it and always closes it. */
  const withDatabase = async (url, work) => {
    const { db } = await packages();
    const database = db.createDatabase(
      db.readDatabaseConfig({
        DATABASE_URL: url,
        DB_POOL_MAX: '1',
        DB_CONNECT_TIMEOUT_MS: '2000',
        DB_STATEMENT_TIMEOUT_MS: '5000',
      }),
      () => undefined,
    );
    try {
      return await work(database.db, await packages());
    } finally {
      await database.close();
    }
  };
  /** psql has already printed its error code; a failure is reported as `failure`. */
  const asSuperuser = (failure, work) => {
    try {
      work();
    } catch {
      throw new Error(`${failure}; ${SEE_README}`);
    }
  };
  const asRuntime = (work) =>
    withDatabase(readRole(root, 'api').DATABASE_URL, work);

  return {
    /** The audit table is there, and the ordinary API login is not more than it should be. */
    async checkMigrated() {
      const problems = await asRuntime((db, { admin }) =>
        admin.localSetup.checkRuntimeDatabaseRole(db),
      );
      if (problems.length > 0)
        throw new Error(
          `the API database login is not as expected: ${problems.join('; ')}`,
        );
    },

    findUserIdByEmail: (email) =>
      asRuntime((db, { authn }) =>
        authn.createUserDirectory(db).findUserIdByEmail(email),
      ),

    adminRoleExists: () =>
      asRuntime((db, { admin }) => admin.localSetup.allowanceRoleExists(db)),

    /** The login stays disabled until the role, its grants and its password are all in place. */
    async createAdminRole(password) {
      const grants = grantSql();
      // Refuses a grant file the login check could not verify, before anything is created.
      (await packages()).admin.expectedAllowanceRights(grants);
      asSuperuser(
        `creating the ${ROLE} role failed and may be half done`,
        () => {
          psql(
            [],
            `BEGIN;
CREATE ROLE ${ROLE} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
${grants}
COMMIT;
`,
          );
          // psql hashes the password before sending it; it arrives on stdin, never in argv.
          psql(['-c', `\\password ${ROLE}`], `${password}\n${password}\n`);
          psql([], `ALTER ROLE ${ROLE} LOGIN;\n`);
        },
      );
    },

    /** Gives the existing login the rights the grant file has gained since it was created. */
    async applyAdminGrants() {
      const grants = grantSql();
      (await packages()).admin.expectedAllowanceRights(grants);
      asSuperuser(
        `applying the grant file to the existing ${ROLE} role failed; its rights are as they were`,
        () => psql([], `BEGIN;\n${grants}\nCOMMIT;\n`),
      );
    },

    /** Logs in with the stored password and requires exactly the expected rights. */
    async checkAdminLogin(url) {
      const { unexpected, missing } = await withDatabase(url, (db, { admin }) =>
        admin.localSetup.checkAllowanceDatabaseRole(db, grantSql()),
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
        `Local Admin access ${renewed ? 'renewed' : 'set up'} until ${expiresAt}. Restart \`pnpm dev\` to use it.`,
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

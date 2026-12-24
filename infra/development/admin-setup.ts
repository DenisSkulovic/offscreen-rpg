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
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  ADMIN_DATABASE_ROLE,
  adminDatabaseUrl,
  assertAdminUserId,
  createAdminProfile,
  findAdminProfile,
  moveAdminProfile,
  readAdminProfile,
  replaceAdminProfile,
} from './config/admin-profile.ts';
import { DATABASE } from './config/checkout.ts';
import { readRole } from './config/role.ts';
import { codeOf, messageOf } from './errors.ts';

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const ROLE = ADMIN_DATABASE_ROLE;
const GRANTS_FILE = new URL('./admin-allowance-grants.sql', import.meta.url);
const SEE_README = 'see "Local Admin access" in infra/development/README.md';

/** The database work of setup, step by step; `localDatabase` does it, tests stand in for it. */
export interface SetupDatabase {
  checkMigrated(): Promise<void>;
  findUserIdByEmail(email: string): Promise<string | undefined>;
  adminRoleExists(): Promise<boolean>;
  createAdminRole(password: string): Promise<void>;
  applyAdminGrants(): Promise<void>;
  checkAdminLogin(url: string): Promise<void>;
}

/** What setup asks of the database with one login. */
export interface LoginConnection {
  /** What is wrong with the API's ordinary login; an empty list means nothing is. */
  listRuntimeProblems(): Promise<readonly string[]>;
  findUserIdByEmail(email: string): Promise<string | undefined>;
  allowanceRoleExists(): Promise<boolean>;
  compareAllowanceRights(grantSql: string): Promise<{
    readonly unexpected: readonly string[];
    readonly missing: readonly string[];
  }>;
  close(): Promise<void>;
}

/** Logging in, and reading the grant file as the login check does. */
export interface Logins {
  /** Throws for a grant file the login check could not verify. */
  assertReadableGrants(grantSql: string): void;
  connect(url: string): LoginConnection;
}

/** Runs psql as the bootstrap superuser with these arguments and this standard input. */
export type Psql = (args: readonly string[], input: string) => unknown;

/** Creates or renews this checkout's Admin profile. `database` is `localDatabase(root)`. */
export async function setupAdmin(
  root: string,
  email: string,
  database: SetupDatabase,
  now = new Date(),
): Promise<{ renewed: boolean; expiresAt: string }> {
  const state = findAdminProfile(root);
  const profile =
    state === undefined ? undefined : readAdminProfile(root, state);

  await database.checkMigrated();
  const userId = await database.findUserIdByEmail(email);
  if (!userId) {
    throw new Error('no signed-up user has that email; sign up first');
  }
  assertAdminUserId(userId);
  const expiresAt = new Date(now.getTime() + LIFETIME_MS).toISOString();
  const roleExists = await database.adminRoleExists();

  if (state !== undefined && profile !== undefined) {
    if (profile.userId !== userId) {
      throw new Error(
        `the existing Admin profile belongs to another user; nothing was changed; ${SEE_README}`,
      );
    }
    if (!roleExists) {
      throw new Error(
        `the Admin profile exists but the ${ROLE} database role does not; ${SEE_README}`,
      );
    }
    await database.applyAdminGrants();
    await database.checkAdminLogin(profile.databaseUrl);
    // Same user, designation and password; only the expiry moves.
    replaceAdminProfile(root, state, { ...profile, expiresAt });
    if (state === 'disabled') {
      moveAdminProfile(root, 'disabled', 'active');
    }
    return { renewed: true, expiresAt };
  }

  if (roleExists) {
    throw new Error(
      `the ${ROLE} database role exists but this checkout has no Admin profile for it; ${SEE_README}`,
    );
  }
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
export function disableAdmin(root: string): void {
  const state = findAdminProfile(root);
  if (!state) {
    throw new Error('local Admin access was never set up here');
  }
  readAdminProfile(root, state);
  if (state === 'active') {
    moveAdminProfile(root, 'active', 'disabled');
  }
}

/** Runs psql inside this checkout's PostgreSQL container as the bootstrap superuser. */
function containerPsql(root: string): Psql {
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
    if (result.status !== 0) {
      throw new Error('psql failed');
    }
  };
}

/** The built packages setup needs: the database client, AuthN and Admin's two login checks. */
async function loadLogins(): Promise<Logins> {
  const [db, authn, admin] = await Promise.all([
    import('../../packages/foundation/db/dist/src/index.js'),
    import('../../packages/platform/authn/dist/src/index.js'),
    import('../../packages/domain/admin/dist/src/index.js'),
  ]);
  const { localSetup } = admin.createAdminLoginServices();
  return {
    assertReadableGrants(grantSql) {
      admin.expectedAllowanceRights(grantSql);
    },
    connect(url) {
      const database = db.createDatabase(
        db.readDatabaseConfig({
          DATABASE_URL: url,
          DB_POOL_MAX: '1',
          DB_CONNECT_TIMEOUT_MS: '2000',
          DB_STATEMENT_TIMEOUT_MS: '5000',
        }),
        () => undefined,
      );
      const login = database.db;
      return {
        listRuntimeProblems: () => localSetup.checkRuntimeDatabaseRole(login),
        findUserIdByEmail: (email) =>
          authn.createUserDirectory(login).findUserIdByEmail(email),
        allowanceRoleExists: () => localSetup.allowanceRoleExists(login),
        compareAllowanceRights: (grantSql) =>
          localSetup.checkAllowanceDatabaseRole(login, grantSql),
        close: () => database.close(),
      };
    },
  };
}

/**
 * Database errors can carry SQL, bound values and the email, so only the step and the
 * error code are shown. Our own messages have neither a code nor a cause.
 */
export function safeMessage(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = codeOf(error) ?? codeOf(cause);
  if (code === undefined && cause === undefined) {
    return messageOf(error);
  }
  return `a database, file or process step failed (${typeof code === 'string' && /^\w{1,32}$/.test(code) ? code : 'no code'})`;
}

/**
 * The database work of setup. Reads use the ordinary API login; only role creation uses the
 * bootstrap superuser, which never leaves the container. Tests replace `psql` and `logins`.
 */
export function localDatabase(
  root: string,
  io: { readonly psql?: Psql; readonly logins?: Logins } = {},
): SetupDatabase {
  const { psql = containerPsql(root) } = io;
  let loaded: Promise<Logins> | undefined;
  const logins = () =>
    (loaded ??= io.logins ? Promise.resolve(io.logins) : loadLogins());
  const grantSql = () => readFileSync(GRANTS_FILE, 'utf8');
  /** Opens one connection as `url`, runs `work` with it and always closes it. */
  const withLogin = async <T>(
    url: string,
    work: (login: LoginConnection) => Promise<T>,
  ): Promise<T> => {
    const login = (await logins()).connect(url);
    try {
      return await work(login);
    } finally {
      await login.close();
    }
  };
  /** psql has already printed its error code; a failure is reported as `failure`. */
  const asSuperuser = (failure: string, work: () => void) => {
    try {
      work();
    } catch {
      throw new Error(`${failure}; ${SEE_README}`);
    }
  };
  const asRuntime = <T>(work: (login: LoginConnection) => Promise<T>) =>
    withLogin(readRole(root, 'api').DATABASE_URL, work);

  return {
    /** The audit table is there, and the ordinary API login is not more than it should be. */
    async checkMigrated() {
      const problems = await asRuntime((login) => login.listRuntimeProblems());
      if (problems.length > 0) {
        throw new Error(
          `the API database login is not as expected: ${problems.join('; ')}`,
        );
      }
    },

    findUserIdByEmail: (email) =>
      asRuntime((login) => login.findUserIdByEmail(email)),

    adminRoleExists: () => asRuntime((login) => login.allowanceRoleExists()),

    /** The login stays disabled until the role, its grants and its password are all in place. */
    async createAdminRole(password) {
      const grants = grantSql();
      // Refuses a grant file the login check could not verify, before anything is created.
      (await logins()).assertReadableGrants(grants);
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
      (await logins()).assertReadableGrants(grants);
      asSuperuser(
        `applying the grant file to the existing ${ROLE} role failed; its rights are as they were`,
        () => {
          psql([], `BEGIN;\n${grants}\nCOMMIT;\n`);
        },
      );
    },

    /** Logs in with the stored password and requires exactly the expected rights. */
    async checkAdminLogin(url) {
      const { unexpected, missing } = await withLogin(url, (login) =>
        login.compareAllowanceRights(grantSql()),
      );
      if (unexpected.length > 0 || missing.length > 0) {
        throw new Error(
          `the ${ROLE} login does not have exactly the expected rights; unexpected: [${unexpected.join('; ')}] missing: [${missing.join('; ')}]; ${SEE_README}`,
        );
      }
    },
  };
}

const invoked =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const root = process.cwd();
  const [command, email, ...rest] = process.argv.slice(2);
  try {
    if (command === 'setup' && email !== undefined && rest.length === 0) {
      const { renewed, expiresAt } = await setupAdmin(
        root,
        email,
        localDatabase(root),
      );
      console.log(
        `Local Admin access ${renewed ? 'renewed' : 'set up'} until ${expiresAt}. Restart \`pnpm dev\` to use it.`,
      );
    } else if (command === 'disable' && email === undefined) {
      disableAdmin(root);
      console.log(
        'Local Admin access disabled. An API that is already running keeps it until you restart it.',
      );
    } else {
      throw new Error('usage: admin-setup.ts setup <email> | disable');
    }
  } catch (error) {
    console.error(`dev admin: ${safeMessage(error)}`);
    process.exit(1);
  }
}

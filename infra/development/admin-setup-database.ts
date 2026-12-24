// What `pnpm dev:admin setup` does in this checkout's database. Reads use the ordinary API login; only
// role creation and its grants use the bootstrap superuser, which never leaves the container.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN_DATABASE_ROLE } from './config/admin-profile.ts';
import { DATABASE } from './config/checkout.ts';
import { readRole } from './config/role.ts';

export const ROLE = ADMIN_DATABASE_ROLE;
export const SEE_README =
  'see "Local Admin access" in infra/development/README.md';
const GRANTS_FILE = new URL('./admin-allowance-grants.sql', import.meta.url);

/** The database work of setup, step by step; `LocalSetupDatabase` does it, tests stand in for it. */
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

const readGrants = () => readFileSync(GRANTS_FILE, 'utf8');

export class LocalSetupDatabase implements SetupDatabase {
  private readonly root: string;
  private readonly psql: Psql;
  private logins: Promise<Logins> | undefined;

  /** Tests replace `psql` and `logins`. */
  constructor(
    root: string,
    {
      psql = containerPsql(root),
      logins,
    }: { readonly psql?: Psql; readonly logins?: Logins } = {},
  ) {
    this.root = root;
    this.psql = psql;
    this.logins = logins && Promise.resolve(logins);
  }

  /** The audit table is there, and the ordinary API login is not more than it should be. */
  async checkMigrated(): Promise<void> {
    const problems = await this.asRuntime((login) =>
      login.listRuntimeProblems(),
    );
    if (problems.length > 0) {
      throw new Error(
        `the API database login is not as expected: ${problems.join('; ')}`,
      );
    }
  }

  findUserIdByEmail(email: string): Promise<string | undefined> {
    return this.asRuntime((login) => login.findUserIdByEmail(email));
  }

  adminRoleExists(): Promise<boolean> {
    return this.asRuntime((login) => login.allowanceRoleExists());
  }

  /** The login stays disabled until the role, its grants and its password are all in place. */
  async createAdminRole(password: string): Promise<void> {
    const grants = await this.verifiableGrants();
    this.asSuperuser(
      `creating the ${ROLE} role failed and may be half done`,
      () => {
        this.psql(
          [],
          `BEGIN;
CREATE ROLE ${ROLE} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
${grants}
COMMIT;
`,
        );
        // psql hashes the password before sending it; it arrives on stdin, never in argv.
        this.psql(['-c', `\\password ${ROLE}`], `${password}\n${password}\n`);
        this.psql([], `ALTER ROLE ${ROLE} LOGIN;\n`);
      },
    );
  }

  /** Gives the existing login the rights the grant file has gained since it was created. */
  async applyAdminGrants(): Promise<void> {
    const grants = await this.verifiableGrants();
    this.asSuperuser(
      `applying the grant file to the existing ${ROLE} role failed; its rights are as they were`,
      () => {
        this.psql([], `BEGIN;\n${grants}\nCOMMIT;\n`);
      },
    );
  }

  /** Logs in with the stored password and requires exactly the expected rights. */
  async checkAdminLogin(url: string): Promise<void> {
    const { unexpected, missing } = await this.withLogin(url, (login) =>
      login.compareAllowanceRights(readGrants()),
    );
    if (unexpected.length > 0 || missing.length > 0) {
      throw new Error(
        `the ${ROLE} login does not have exactly the expected rights; unexpected: [${unexpected.join('; ')}] missing: [${missing.join('; ')}]; ${SEE_README}`,
      );
    }
  }

  /** Refuses a grant file the login check could not verify, before anything is changed. */
  private async verifiableGrants(): Promise<string> {
    const grants = readGrants();
    (await this.loadedLogins()).assertReadableGrants(grants);
    return grants;
  }

  private loadedLogins(): Promise<Logins> {
    return (this.logins ??= loadLogins());
  }

  /** psql has already printed its error code; a failure is reported as `failure`. */
  private asSuperuser(failure: string, work: () => void): void {
    try {
      work();
    } catch {
      throw new Error(`${failure}; ${SEE_README}`);
    }
  }

  private asRuntime<T>(
    work: (login: LoginConnection) => Promise<T>,
  ): Promise<T> {
    return this.withLogin(readRole(this.root, 'api').DATABASE_URL, work);
  }

  /** Opens one connection as `url`, runs `work` with it and always closes it. */
  private async withLogin<T>(
    url: string,
    work: (login: LoginConnection) => Promise<T>,
  ): Promise<T> {
    const login = (await this.loadedLogins()).connect(url);
    try {
      return await work(login);
    } finally {
      await login.close();
    }
  }
}

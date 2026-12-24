// The stack's own database: the exact `game_migrate` and `game_runtime` roles, the real migration
// history, and the restricted login of local Admin.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadFrom, REPO_ROOT } from './workspace';

export interface StackDatabase {
  /** `game_runtime`: the API, the Worker and the test process (sessions, readbacks). */
  readonly runtimeUrl: string;
  /** `game_migrate`: the test process only, for the Usage operator commands. */
  readonly migratorUrl: string;
  /** `game_admin_allowance`: the API's Admin part only. */
  readonly allowanceUrl: string;
  drop(): Promise<void>;
}

interface TestDatabase {
  readonly urls: { owner: string; runtime: string; admin: string };
  readonly admin: { query(text: string): Promise<unknown> };
  close(): Promise<void>;
}

const ALLOWANCE_LOGIN = 'game_admin_allowance';

/** The login with exactly the rights of the local grant file, which names the local database. */
async function createAllowanceLogin({
  urls,
  admin,
}: TestDatabase): Promise<string> {
  const grants = readFileSync(
    join(REPO_ROOT, 'infra/development/admin-allowance-grants.sql'),
    'utf8',
  );
  const url = new URL(urls.admin);
  const name = url.pathname.slice(1);
  url.username = ALLOWANCE_LOGIN;
  url.password = 'disposable';
  await admin.query(
    `create role ${ALLOWANCE_LOGIN} login noinherit password '${url.password}'`,
  );
  await admin.query(
    grants.replace('ON DATABASE game ', `ON DATABASE ${name} `),
  );
  return url.href;
}

export async function createStackDatabase(
  adminUrl: string,
): Promise<StackDatabase> {
  // The test database reads DB_TEST_ADMIN_URL; the stack passes the admin URL it was given.
  const previous = process.env.DB_TEST_ADMIN_URL;
  process.env.DB_TEST_ADMIN_URL = adminUrl;
  try {
    const { createTestDatabase } = await loadFrom<{
      createTestDatabase: () => Promise<TestDatabase>;
    }>('packages/foundation/db', './dist/src/test-database/index.js', [
      'createTestDatabase',
    ]);
    const database = await createTestDatabase();
    return {
      migratorUrl: database.urls.owner,
      runtimeUrl: database.urls.runtime,
      allowanceUrl: await createAllowanceLogin(database),
      drop: () => database.close(),
    };
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(process.env, 'DB_TEST_ADMIN_URL');
    } else {
      process.env.DB_TEST_ADMIN_URL = previous;
    }
  }
}

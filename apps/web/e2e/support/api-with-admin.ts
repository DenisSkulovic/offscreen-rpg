// The API of the stack: the application's own startup with its Admin part, opened for one operator.
// Local Admin's own entry reads the profile and the database of a developer's checkout, which a test
// must not touch; `infra/development/local-admin.e2e.ts` proves that way in. Node runs this file as it
// is, so it imports nothing of the harness, and it loads the built modules by path: `apps/web` may not
// import them.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Pool {
  readonly db: unknown;
  close(): Promise<void>;
}
/** What `startApi` hands to the opener of Admin. */
interface Opening {
  readonly runtimeDb: unknown;
  readonly logger: { error(message: string): void };
}
interface Api {
  readonly startApi: (
    env: NodeJS.ProcessEnv,
    parts: {
      openLocalAdmin(opening: Opening): Promise<{
        operations: unknown;
        close(): Promise<void>;
      }>;
    },
  ) => Promise<void>;
}
interface Admin {
  readonly createAdminServices: (parts: {
    db: unknown;
    usageDb: unknown;
    environment: string;
    grants: readonly unknown[];
    reportFailure(step: string, error: unknown): void;
  }) => unknown;
}
interface Database {
  readonly createDatabase: (config: unknown, onError: () => void) => Pool;
  readonly readDatabaseConfig: (
    env: Record<string, string | undefined>,
  ) => unknown;
}

const hasMember = <T>(value: unknown, name: keyof T): value is T =>
  typeof value === 'object' && value !== null && name in value;

/** The built module of a unit; the stack starts the API in `apps/api`. */
async function load<T>(file: string, member: keyof T & string): Promise<T> {
  const loaded: unknown = await import(
    pathToFileURL(join(process.cwd(), '../..', file)).href
  );
  if (!hasMember<T>(loaded, member)) {
    throw new Error(`E2E harness: ${file} lacks ${member}`);
  }
  return loaded;
}

const ENVIRONMENT = `offscreen-${'e2e0'.repeat(4)}`;
const { ADMIN_DATABASE_URL, OFFSCREEN_E2E_OPERATOR } = process.env;

/** What a local profile grants its operator. */
const grants = [
  { action: 'control.enter', resourceUserId: null },
  { action: 'account.summary.read', resourceUserId: OFFSCREEN_E2E_OPERATOR },
  { action: 'account.usage.read', resourceUserId: null },
  { action: 'account.allowance.set', resourceUserId: null },
].map((grant) => ({
  ...grant,
  designationId: '00000000-0000-4000-8000-0000000000e2',
  actorUserId: OFFSCREEN_E2E_OPERATOR,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: '2999-01-01T00:00:00.000Z',
}));

async function openLocalAdmin({ runtimeDb, logger }: Opening) {
  // Loaded here so that telemetry has started before the database driver is imported.
  const { createAdminServices } = await load<Admin>(
    'packages/domain/admin/dist/src/index.js',
    'createAdminServices',
  );
  const { createDatabase, readDatabaseConfig } = await load<Database>(
    'packages/foundation/db/dist/src/index.js',
    'createDatabase',
  );
  const failed = (what: string) => {
    logger.error(`e2e admin: ${what}`);
  };
  const pool = createDatabase(
    readDatabaseConfig({ DATABASE_URL: ADMIN_DATABASE_URL, DB_POOL_MAX: '2' }),
    () => {
      failed('the database connection was lost');
    },
  );
  return {
    operations: createAdminServices({
      db: runtimeDb,
      usageDb: pool.db,
      environment: ENVIRONMENT,
      grants,
      reportFailure: (step, error) => {
        failed(`${step}: ${String(error)}`);
      },
    }),
    close: () => pool.close(),
  };
}

const { startApi } = await load<Api>(
  'apps/api/dist/src/start-api.js',
  'startApi',
);
await startApi(process.env, { openLocalAdmin });

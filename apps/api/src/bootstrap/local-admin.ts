import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  createAdminLoginServices,
  createAdminServices,
  errorCode,
} from '@offscreen/admin';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import { readConfig } from '../config/env.schema.js';
import type { LocalAdmin } from '../modules/admin/admin.module.js';
import { errorMessage } from './error-message.js';

/** What the ordinary startup already has. */
export type AdminHost = Readonly<{
  env: Record<string, string | undefined>;
  /** The ordinary `game_runtime` pool: AuthN reads and audit inserts. */
  runtimeDb: Database['db'];
  cookiePrefix: string | undefined;
  logger: Logger;
}>;

export type OpenLocalAdmin = (host: AdminHost) => Promise<LocalAdmin>;

// From `dist/src/bootstrap` up to the checkout.
const THIS_CHECKOUT = fileURLToPath(
  new URL('../../../../../', import.meta.url),
);

const { localSetup } = createAdminLoginServices();

/** The checkout's files this startup reads. */
const checkoutFiles = {
  realPath: (path: string) => realpathSync(path),
  readProfile: (...args: Parameters<typeof localSetup.readProfile>) =>
    localSetup.readProfile(...args),
  readGrants: (path: string) => readFileSync(path, 'utf8'),
};

/**
 * Checks that this is a local development process of this checkout and that both
 * database logins are what they should be. Opens the dedicated allowance pool; throws,
 * with that pool closed, before anything listens.
 */
export async function openLocalAdmin(
  argv: string[],
  { env, runtimeDb, cookiePrefix, logger }: AdminHost,
  /** Replaced only by tests. */
  {
    checkout = THIS_CHECKOUT,
    openDatabase = createDatabase,
    files = checkoutFiles,
  } = {},
): Promise<LocalAdmin> {
  // The reasons are fixed text: no file value, URL or driver message is logged.
  const refuse = (reason: string): never => {
    logger.error(`local admin: ${reason}`);
    throw new Error(`local admin: ${reason}`);
  };

  if (
    env.NODE_ENV !== 'development' ||
    !['development-poc', undefined].includes(env.OFFSCREEN_DEPLOYMENT)
  ) {
    refuse('only for local development');
  }
  if (readConfig(env).host !== '127.0.0.1') {
    refuse('the API must listen on 127.0.0.1');
  }

  const root = files.realPath(checkout);
  // The same name as `projectName` in infra/development/config.mjs.
  const environment = `offscreen-${createHash('sha256').update(root).digest('hex').slice(0, 16)}`;
  const { values } = parseArgs({
    args: argv,
    options: { environment: { type: 'string' }, profile: { type: 'string' } },
  });
  const profilePath = join(root, '.env.admin');
  if (values.environment !== environment || values.profile !== profilePath) {
    refuse('--environment and --profile must name this checkout');
  }

  let profile;
  try {
    profile = files.readProfile(profilePath, {
      environment,
      cookiePrefix: cookiePrefix ?? '',
      runtimeDatabaseUrl: env.DATABASE_URL ?? '',
    });
  } catch (error) {
    // The profile reader's messages never contain file values.
    logger.error(errorMessage(error));
    throw error;
  }
  if (env.ADMIN_DATABASE_URL !== profile.databaseUrl) {
    refuse('ADMIN_DATABASE_URL does not match the profile');
  }
  if (Date.parse(profile.expiresAt) <= Date.now()) {
    logger.warn(
      'local admin: the grants have expired; renew with `pnpm dev:admin setup <email>` and restart',
    );
  }

  const checkFailed = (error: unknown) =>
    refuse(`could not check a database login (${errorCode(error)})`);
  const runtimeProblems = await localSetup
    .checkRuntimeDatabaseRole(runtimeDb)
    .catch(checkFailed);
  if (runtimeProblems.length > 0) {
    refuse(
      `the API database login is not as expected: [${runtimeProblems.join('; ')}]`,
    );
  }

  const pool = openDatabase(
    readDatabaseConfig(
      {
        DATABASE_URL: profile.databaseUrl,
        DB_POOL_MAX: '2',
        DB_CONNECT_TIMEOUT_MS: '2000',
        DB_STATEMENT_TIMEOUT_MS: '5000',
        DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
      },
      'api-admin',
    ),
    () => {
      logger.error('admin database connection error outside a request');
    },
  );
  try {
    const { unexpected, missing } = await localSetup
      .checkAllowanceDatabaseRole(
        pool.db,
        files.readGrants(
          join(root, 'infra/development/admin-allowance-grants.sql'),
        ),
      )
      .catch(checkFailed);
    if (unexpected.length > 0 || missing.length > 0) {
      refuse(
        `the database login is not as expected; unexpected: [${unexpected.join('; ')}] missing: [${missing.join('; ')}]; run \`pnpm dev:admin setup <email>\`, then start again`,
      );
    }
    const { grants } = profile;
    const reportFailure = (step: string, error: unknown) => {
      logger.error(`local admin: ${step} failed (${errorCode(error)})`);
    };
    // Reported only from here: a refused login never shows up as a pool.
    const reported = withPoolMetrics(pool, 'admin');
    return {
      operations: createAdminServices({
        db: runtimeDb,
        usageDb: pool.db,
        environment,
        grants,
        reportFailure,
      }),
      close: () => reported.close(),
    };
  } catch (error) {
    await pool.close().catch(() => undefined);
    throw error;
  }
}

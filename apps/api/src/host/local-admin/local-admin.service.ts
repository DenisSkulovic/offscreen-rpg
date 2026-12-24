import { createHash } from 'node:crypto';
import { join } from 'node:path';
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
import { readConfig } from '../../config/env.rules.js';
import type { LocalAdmin } from '../../modules/admin/admin.module.js';
import { CheckoutFilesClient } from './checkout-files.client.js';

/** What the ordinary startup already has. */
export type AdminHost = Readonly<{
  env: Record<string, string | undefined>;
  /** The ordinary `game_runtime` pool: AuthN reads and audit inserts. */
  runtimeDb: Database['db'];
  cookiePrefix: string | undefined;
  logger: Logger;
}>;

type Files = Pick<
  CheckoutFilesClient,
  'checkout' | 'realPath' | 'readProfile' | 'readGrants'
>;
type Profile = ReturnType<Files['readProfile']>;

/** This checkout as the startup names it. */
type Checkout = Readonly<{
  root: string;
  environment: string;
  profilePath: string;
}>;

export class LocalAdminService {
  private readonly localSetup = createAdminLoginServices().localSetup;

  constructor(
    /** Both replaced only by tests. */
    private readonly files: Files = new CheckoutFilesClient(),
    private readonly openDatabase: typeof createDatabase = createDatabase,
  ) {}

  /**
   * Checks that this is a local development process of this checkout and that both
   * database logins are what they should be. Opens the dedicated allowance pool; throws,
   * with that pool closed, before anything listens.
   */
  async open(argv: string[], host: AdminHost): Promise<LocalAdmin> {
    const { logger } = host;
    this.requireLocalDevelopment(host);
    const checkout = this.requireThisCheckout(argv, logger);
    const profile = this.readProfile(host, checkout);
    await this.checkRuntimeLogin(host);
    const pool = this.openStaffPool(profile, logger);
    try {
      await this.checkStaffLogin(pool, checkout, logger);
      return this.staffParts(pool, host, { checkout, profile });
    } catch (error) {
      await pool.close().catch(() => undefined);
      throw error;
    }
  }

  /** The reasons are fixed text: no file value, URL or driver message is logged. */
  private refuse(logger: Logger, reason: string): never {
    logger.error(`local admin: ${reason}`);
    throw new Error(`local admin: ${reason}`);
  }

  private refuseUnchecked(logger: Logger, error: unknown): never {
    return this.refuse(
      logger,
      `could not check a database login (${errorCode(error)})`,
    );
  }

  private requireLocalDevelopment({ env, logger }: AdminHost): void {
    if (
      env.NODE_ENV !== 'development' ||
      !['development-poc', undefined].includes(env.OFFSCREEN_DEPLOYMENT)
    ) {
      this.refuse(logger, 'only for local development');
    }
    if (readConfig(env).host !== '127.0.0.1') {
      this.refuse(logger, 'the API must listen on 127.0.0.1');
    }
  }

  private requireThisCheckout(argv: string[], logger: Logger): Checkout {
    const root = this.files.realPath(this.files.checkout);
    // The same name as `projectName` in infra/development/config/checkout.mjs.
    const environment = `offscreen-${createHash('sha256').update(root).digest('hex').slice(0, 16)}`;
    const { values } = parseArgs({
      args: argv,
      options: {
        environment: { type: 'string' },
        profile: { type: 'string' },
      },
    });
    const profilePath = join(root, '.env.admin');
    if (values.environment !== environment || values.profile !== profilePath) {
      this.refuse(
        logger,
        '--environment and --profile must name this checkout',
      );
    }
    return { root, environment, profilePath };
  }

  /** The profile, matching the settings; expired grants only warn. */
  private readProfile(
    { env, cookiePrefix, logger }: AdminHost,
    { environment, profilePath }: Checkout,
  ): Profile {
    let profile: Profile;
    try {
      profile = this.files.readProfile(profilePath, {
        environment,
        cookiePrefix: cookiePrefix ?? '',
        runtimeDatabaseUrl: env.DATABASE_URL ?? '',
      });
    } catch (error) {
      // The profile reader's messages never contain file values.
      logger.error(error instanceof Error ? error.message : String(error));
      throw error;
    }
    if (env.ADMIN_DATABASE_URL !== profile.databaseUrl) {
      this.refuse(logger, 'ADMIN_DATABASE_URL does not match the profile');
    }
    if (Date.parse(profile.expiresAt) <= Date.now()) {
      logger.warn(
        'local admin: the grants have expired; renew with `pnpm dev:admin setup <email>` and restart',
      );
    }
    return profile;
  }

  private async checkRuntimeLogin({
    runtimeDb,
    logger,
  }: AdminHost): Promise<void> {
    const problems = await this.localSetup
      .checkRuntimeDatabaseRole(runtimeDb)
      .catch((error: unknown) => this.refuseUnchecked(logger, error));
    if (problems.length > 0) {
      this.refuse(
        logger,
        `the API database login is not as expected: [${problems.join('; ')}]`,
      );
    }
  }

  private openStaffPool(profile: Profile, logger: Logger): Database {
    return this.openDatabase(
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
  }

  private async checkStaffLogin(
    pool: Database,
    { root }: Checkout,
    logger: Logger,
  ): Promise<void> {
    const { unexpected, missing } = await this.localSetup
      .checkAllowanceDatabaseRole(
        pool.db,
        this.files.readGrants(
          join(root, 'infra/development/admin-allowance-grants.sql'),
        ),
      )
      .catch((error: unknown) => this.refuseUnchecked(logger, error));
    if (unexpected.length > 0 || missing.length > 0) {
      this.refuse(
        logger,
        `the database login is not as expected; unexpected: [${unexpected.join('; ')}] missing: [${missing.join('; ')}]; run \`pnpm dev:admin setup <email>\`, then start again`,
      );
    }
  }

  private staffParts(
    pool: Database,
    { runtimeDb, logger }: AdminHost,
    { checkout, profile }: { checkout: Checkout; profile: Profile },
  ): LocalAdmin {
    // Reported only from here: a refused login never shows up as a pool.
    const reported = withPoolMetrics(pool, 'admin');
    return {
      operations: createAdminServices({
        db: runtimeDb,
        usageDb: pool.db,
        environment: checkout.environment,
        grants: profile.grants,
        reportFailure: (step: string, error: unknown) => {
          logger.error(`local admin: ${step} failed (${errorCode(error)})`);
        },
      }),
      close: () => reported.close(),
    };
  }
}

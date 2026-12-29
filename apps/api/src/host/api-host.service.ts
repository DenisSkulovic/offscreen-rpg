// The default import is the object mocked timers replace; a named import would keep the real timer.
import { constants } from 'node:os';
import timers from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import type { RedisClient } from '@offscreen/cache';
import { createAuthnServices, readAuthConfig } from '@offscreen/authn';
import { StarterReleaseError } from '@offscreen/content-packages';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import type { LocalInspectionRegistration } from '../app.module.js';
import { createApp } from '../app.js';
import { readConfig } from '../config/env.rules.js';
import { findRefusedSettings } from '../config/refused-settings.rules.js';
import type { HostTlsClient } from '../config/host-tls.client.js';
import type { LocalAdmin } from '../modules/admin/admin.module.js';
import type { StoryRuntimeDependencies } from '../modules/story-play/story-play.providers.js';
import type { ProcessEndClient } from './process-end.client.js';
import type { ProcessRedisClient } from './redis.client.js';
import { CannotOpenError, type StartupPart } from './startup.errors.js';
import type { StoryRuntimeService } from './story-runtime/story-runtime.service.js';

/**
 * Policy (API-65): how long admitted work may take to drain. The 30 s termination grace period
 * also holds the workloads' pre-stop delay (5 s) and the telemetry flush after it (at most 5 s).
 */
export const DRAIN_DEADLINE_MS = 20_000;

/**
 * Supplied only by `admin-dev-main.ts` (`LocalAdminService.open`). The shape is declared here
 * so that nothing imports `local-admin/`: the release image is built without it.
 */
export type OpenLocalAdmin = (
  host: Readonly<{
    env: Record<string, string | undefined>;
    runtimeDb: Database['db'];
    cookiePrefix: string | undefined;
    logger: Logger;
  }>,
) => Promise<LocalAdmin>;

/** What only the local development entries pass. */
export type LocalParts = Readonly<{
  /** Passed only by `admin-dev-main.ts`; without it no admin credential is read. */
  openLocalAdmin?: OpenLocalAdmin | undefined;
  localInspection?: LocalInspectionRegistration | undefined;
  /** Serves the page over the API's description (API-82). */
  serveDescription?: ((app: INestApplication) => void) | undefined;
}>;

/** The codes of the system and of a name that was not found: a fixed list, so none holds foreign text. */
const KNOWN_CODES: ReadonlySet<string> = new Set([
  ...Object.keys(constants.errno),
  'ENOTFOUND',
  'EAI_AGAIN',
]);

type Environment = Record<string, string | undefined>;
type App = Awaited<ReturnType<typeof createApp>>;
type Config = ReturnType<typeof readConfig>;

/** What one startup is given. */
type Startup = Readonly<{
  env: Environment;
  config: Config;
  local: LocalParts;
}>;

/** What a startup has opened so far, so that a failed one can close it. */
interface Opened {
  app?: App | undefined;
  database?: Database | undefined;
  story?: StoryRuntimeDependencies | undefined;
  admin?: LocalAdmin | undefined;
  redis?: RedisClient | undefined;
}

export class ApiHostService {
  constructor(
    private readonly logger: Logger,
    private readonly storyRuntime: Pick<StoryRuntimeService, 'open'>,
    private readonly processEnd: ProcessEndClient,
    private readonly redisClient: ProcessRedisClient,
    private readonly hostTls: HostTlsClient,
    private readonly flushTelemetry: () => Promise<void>,
  ) {}

  /** Opens what the application needs, listens and drains on a signal. */
  async start(env: Environment, local: LocalParts = {}): Promise<void> {
    this.processEnd.exitOnFatalError(this.logger);
    const opened: Opened = {};
    try {
      const config = readConfig(env);
      const app = await this.openApplication({ env, config, local }, opened);
      await this.attempt('port', async () => {
        await app.listen(config.port, config.host);
        // Before the record: whoever reads it may send a stop at once (API-57).
        this.stopOnSignal(app);
      });
      this.logger.info({ port: config.port }, 'api listening');
    } catch (error) {
      this.logger.error(this.findCause(env, error), 'api startup failed');
      await this.closeAfterFailedStartup(opened);
      await this.flushTelemetry();
      process.exitCode = 1;
    }
  }

  /** Only names and codes of fixed lists (API-95): the text of an error can hold anything. */
  private findCause(env: Environment, error: unknown): object {
    const settings = findRefusedSettings(env);
    if (settings.length > 0) {
      return { settings };
    }
    if (!(error instanceof CannotOpenError)) {
      return {};
    }
    const code = this.findKnownCode(error.cause);
    return { failed: error.failed, ...(code !== undefined && { code }) };
  }

  /** The system's code, such as `EADDRINUSE`, or that of a refused starter release. */
  private findKnownCode(cause: unknown): string | undefined {
    if (cause instanceof StarterReleaseError) {
      return cause.code;
    }
    const code = cause instanceof Error && 'code' in cause ? cause.code : '';
    return typeof code === 'string' && KNOWN_CODES.has(code) ? code : undefined;
  }

  /** One step of the start; its failure names `part`. */
  private async attempt<T>(
    part: StartupPart,
    step: () => T | Promise<T>,
  ): Promise<T> {
    try {
      return await step();
    } catch (error) {
      throw new CannotOpenError(part, error);
    }
  }

  /** Nest's ordered close, bounded by the drain deadline. */
  async shutDownGracefully(
    app: INestApplication,
    deadlineMs = DRAIN_DEADLINE_MS,
  ): Promise<'drained' | 'forced'> {
    const deadline = new AbortController();
    try {
      return await Promise.race([
        app.close().then(() => 'drained' as const),
        timers.setTimeout(deadlineMs, 'forced' as const, {
          signal: deadline.signal,
          ref: false,
        }),
      ]);
    } finally {
      deadline.abort();
    }
  }

  private async openApplication(
    { env, config, local }: Startup,
    opened: Opened,
  ): Promise<App> {
    const redis = await this.attempt('redis client', () =>
      this.redisClient.open(config.redisUrl, this.logger),
    );
    opened.redis = redis;
    const httpsOptions = await this.attempt(
      'host TLS files of DEV_API_TLS_CERT_FILE and DEV_API_TLS_KEY_FILE',
      () => this.hostTls.read(env),
    );
    const authConfig = readAuthConfig(env);
    const database = await this.attempt('database', () =>
      this.openDatabase(env),
    );
    opened.database = database;
    const story = await this.attempt('story content and connections', () =>
      this.storyRuntime.open(env, redis, database.db),
    );
    opened.story = story;
    const admin = await this.attempt('staff access', () =>
      local.openLocalAdmin?.({
        env,
        runtimeDb: database.db,
        cookiePrefix: authConfig.cookiePrefix,
        logger: this.logger,
      }),
    );
    opened.admin = admin;
    opened.app = await this.attempt('application', () =>
      createApp(
        database,
        createAuthnServices(database.db, authConfig, this.logger),
        authConfig.origin,
        {
          logger: this.logger,
          httpsOptions,
          story,
          admin,
          localInspection: local.localInspection,
          trustedProxyHops: config.trustedProxyHops,
          redis,
          billing: config.billing,
        },
      ),
    );
    local.serveDescription?.(opened.app);
    return opened.app;
  }

  private openDatabase(env: Environment): Database {
    return withPoolMetrics(
      createDatabase(readDatabaseConfig(env, 'api'), () => {
        this.logger.error('database connection error outside a request');
      }),
      'runtime',
    );
  }

  /** The exit status is zero only for a clean drain. */
  private stopOnSignal(app: App): void {
    this.processEnd.onStopSignal(() => this.stop(app));
  }

  /** Telemetry is flushed once everything has closed (API-58); a forced stop is logged and exits nonzero. */
  private async stop(app: App): Promise<void> {
    const result = await this.shutDownGracefully(app).catch(
      () => 'forced' as const,
    );
    if (result === 'forced') {
      this.logger.error('api shutdown forced');
    }
    await this.flushTelemetry().catch(() => undefined);
    this.processEnd.exitAfterOutput(result === 'drained' ? 0 : 1);
  }

  /** Closes what a failed startup opened: open connections would keep the process alive. */
  private async closeAfterFailedStartup({
    app,
    database,
    admin,
    story,
    redis,
  }: Opened): Promise<void> {
    // The app's own shutdown closes the database; close it directly only if the app never existed.
    await (app ? app.close() : database?.close())?.catch(() => undefined);
    // Each of these is idempotent, and covers a failure before the app took ownership.
    await admin?.close().catch(() => undefined);
    await story?.close?.().catch(() => undefined);
    this.redisClient.close(redis);
  }
}

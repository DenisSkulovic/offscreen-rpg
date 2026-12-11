import { createLogger } from '@offscreen/observability';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import type { LocalInspectionRegistration } from './app.module.js';
import type { OpenLocalAdmin } from './bootstrap/local-admin.js';
import type { LocalAdmin } from './modules/admin/admin.module.js';
import { createApp } from './app.js';
import {
  exitOnFatalError,
  stopOnSignal,
} from './bootstrap/process-lifecycle.js';
import type { RedisClient } from '@offscreen/cache';
import {
  closeProcessRedis,
  openProcessRedis,
} from './bootstrap/process-redis.js';
import { createStoryRuntime } from './bootstrap/story-runtime.js';
import { readHostTlsOptions } from './config/host-tls.js';
import { readConfig, readStoryArchiveEnabled } from './config/env.schema.js';
import { createAuth, readAuthConfig } from '@offscreen/authn';

export async function run(
  level: string,
  shutdownTelemetry: () => Promise<void>,
  /** Passed only by `admin-dev-main.ts`; without it no admin credential is read. */
  openLocalAdmin?: OpenLocalAdmin,
  /** Passed only by the local development entries. */
  localInspection?: LocalInspectionRegistration,
): Promise<void> {
  const logger = createLogger({ serviceName: 'game-api', level });
  exitOnFatalError(logger);
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let database: ReturnType<typeof createDatabase> | undefined;
  let story: Awaited<ReturnType<typeof createStoryRuntime>> | undefined;
  let admin: LocalAdmin | undefined;
  let redis: RedisClient | undefined;
  try {
    const config = readConfig(process.env);
    redis = openProcessRedis(config.redisUrl, logger);
    const storyArchive = readStoryArchiveEnabled(process.env) ? {} : undefined;
    const httpsOptions = readHostTlsOptions(process.env);
    const authConfig = readAuthConfig(process.env);
    story = await createStoryRuntime(process.env, logger, redis);
    database = withPoolMetrics(
      createDatabase(readDatabaseConfig(process.env, 'api'), () => {
        logger.error('database connection error outside a request');
      }),
      'runtime',
    );
    admin = await openLocalAdmin?.({
      env: process.env,
      runtimeDb: database.db,
      cookiePrefix: authConfig.cookiePrefix,
      logger,
    });
    app = await createApp(
      database,
      createAuth(database.db, authConfig),
      authConfig.origin,
      {
        logger,
        onShutdown: shutdownTelemetry,
        httpsOptions,
        story,
        storyArchive,
        admin,
        localInspection,
        trustedProxyHops: config.trustedProxyHops,
        redis,
      },
    );
    await app.listen(config.port, config.host);
    logger.info({ port: config.port }, 'api listening');
    stopOnSignal(app, logger, shutdownTelemetry);
  } catch {
    // Nothing from the error is logged: even its name is arbitrary text.
    logger.error('api startup failed');
    await closeAfterFailedStartup({ app, database, admin, story, redis });
    await shutdownTelemetry();
    process.exitCode = 1;
  }
}

/** Closes what a failed startup opened: open connections would keep the process alive. */
async function closeAfterFailedStartup(
  opened: Readonly<{
    app: Awaited<ReturnType<typeof createApp>> | undefined;
    database: ReturnType<typeof createDatabase> | undefined;
    admin: LocalAdmin | undefined;
    story: Awaited<ReturnType<typeof createStoryRuntime>> | undefined;
    redis: RedisClient | undefined;
  }>,
): Promise<void> {
  const { app, database, admin, story, redis } = opened;
  // The app's own shutdown closes the database; close it directly only if the app never existed.
  await (app ? app.close() : database?.close())?.catch(() => undefined);
  // Each of these is idempotent, and covers a failure before the app took ownership.
  await admin?.close().catch(() => undefined);
  await story?.close?.().catch(() => undefined);
  closeProcessRedis(redis);
}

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
  try {
    const config = readConfig(process.env);
    const storyArchive = readStoryArchiveEnabled(process.env) ? {} : undefined;
    const httpsOptions = readHostTlsOptions(process.env);
    const authConfig = readAuthConfig(process.env);
    story = await createStoryRuntime(process.env, logger);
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
      },
    );
    await app.listen(config.port, config.host);
    logger.info({ port: config.port }, 'api listening');
    stopOnSignal(app, logger, shutdownTelemetry);
  } catch {
    // Nothing from the error is logged: even its name is arbitrary text.
    logger.error('api startup failed');
    // The app's own shutdown closes the database; close it directly only if the app never existed.
    await (app ? app.close() : database?.close())?.catch(() => undefined);
    // Idempotent; covers a failure before the app took ownership of the admin pool.
    await admin?.close().catch(() => undefined);
    // Idempotent; open story connections would keep the failed process alive.
    await story?.close?.().catch(() => undefined);
    await shutdownTelemetry();
    process.exitCode = 1;
  }
}

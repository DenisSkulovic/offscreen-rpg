import { createLogger } from '@offscreen/observability';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createApp } from './app.js';
import { readHostTlsOptions } from './config/host-tls.js';
import { readConfig } from './config/env.schema.js';
import { createAuth, readAuthConfig } from '@offscreen/authn';

export async function run(
  level: string,
  shutdownTelemetry: () => Promise<void>,
): Promise<void> {
  const logger = createLogger({ serviceName: 'game-api', level });
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let database: ReturnType<typeof createDatabase> | undefined;
  try {
    const config = readConfig(process.env);
    const httpsOptions = readHostTlsOptions(process.env);
    const authConfig = readAuthConfig(process.env);
    database = createDatabase(readDatabaseConfig(process.env), () =>
      logger.error('database connection error outside a request'),
    );
    app = await createApp(
      database,
      createAuth(database.db, authConfig),
      authConfig.origin,
      { logger, onShutdown: shutdownTelemetry, httpsOptions },
    );
    app.enableShutdownHooks();
    await app.listen(config.port, config.host);
    logger.info({ port: config.port }, 'api listening');
  } catch (error) {
    logger.error(
      { errorName: error instanceof Error ? error.name : 'unknown' },
      'api startup failed',
    );
    // The app's own shutdown closes the database; close it directly only if the app never existed.
    await (app ? app.close() : database?.close())?.catch(() => undefined);
    await shutdownTelemetry();
    process.exitCode = 1;
  }
}

import { createApp } from '../app.js';
import { readConfig } from '../config/env.schema.js';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createAuth } from '../modules/auth/auth.js';
import { readAuthConfig } from '../modules/auth/config.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
} from '../runtime-logging.js';

export type StartupStage =
  | 'configuration'
  | 'database-connection'
  | 'application-construction'
  | 'listen';

export let startupStage: StartupStage = 'configuration';

export type StartupResource = 'app' | 'database';

interface Closable {
  close(): Promise<void>;
}

export interface StartApiOptions<A extends Closable> {
  database: Closable;
  checkConnection: () => Promise<void>;
  createApplication: () => Promise<A>;
  listen: (app: A) => Promise<unknown>;
  reportCleanup: (resource: StartupResource, error: unknown) => void;
}

/**
 * Verifies the database, constructs the Nest application and listens. On
 * failure, closes any acquired app then the database; cleanup failures are
 * reported without replacing the original startup error.
 */
export async function startApi<A extends Closable>(
  options: StartApiOptions<A>,
): Promise<A> {
  let app: A | undefined;
  try {
    await options.checkConnection();
    app = await options.createApplication();
    await options.listen(app);
    return app;
  } catch (error) {
    const attempt = async (
      resource: StartupResource,
      close: () => Promise<void>,
    ): Promise<void> => {
      try {
        await close();
      } catch (cleanupError) {
        try {
          options.reportCleanup(resource, cleanupError);
        } catch {
          // The cleanup sink must never replace the original startup failure.
        }
      }
    };
    if (app) {
      const acquired = app;
      await attempt('app', () =>
        Promise.resolve().then(() => acquired.close()),
      );
    }
    await attempt('database', () => options.database.close());
    throw error;
  }
}

export async function bootstrap(): Promise<void> {
  startupStage = 'configuration';
  const config = readConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  const databaseConfig = readDatabaseConfig(process.env);
  const database = createDatabase(databaseConfig, () =>
    apiRuntimeLogger.emit('api.database.background_error', {}),
  );
  await startApi({
    database,
    checkConnection: async () => {
      startupStage = 'database-connection';
      await database.checkConnection();
    },
    createApplication: async () => {
      startupStage = 'application-construction';
      return createApp(database, createAuth(database, authConfig), authConfig.origin, {
        webOwnerHmacSecret: authConfig.secret,
      });
    },
    listen: async (app) => {
      app.enableShutdownHooks();
      startupStage = 'listen';
      await app.listen(config.port, config.host);
    },
    reportCleanup: (resource, error) =>
      apiRuntimeLogger.emit('api.runtime.cleanup_failed', {
        resource,
        errorKind: classifyRuntimeError(error),
      }),
  });
}
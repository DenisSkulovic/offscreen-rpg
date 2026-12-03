import { createApp } from '../app.js';
import { readConfig } from '../config/env.schema.js';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createAuth } from '../modules/auth/auth.js';
import { readAuthConfig } from '../modules/auth/config.js';
import { createCacheAdapter } from '@offscreen/cache';
import { refuseLegacyDocumentModes } from '../legacy-document-modes.js';
import { startApiWithCustody } from './startup-custody.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
  normalizeCacheOperation,
  normalizeRuntimeErrorKind,
} from '../runtime-logging.js';

export type StartupStage =
  | 'configuration'
  | 'cache'
  | 'database-connection'
  | 'application-construction'
  | 'listen';

export let startupStage: StartupStage = 'configuration';

export async function bootstrap(): Promise<void> {
  refuseLegacyDocumentModes(process.env);
  const config = readConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  const databaseConfig = readDatabaseConfig(process.env);
  const database = createDatabase(databaseConfig, () =>
    apiRuntimeLogger.emit('api.database.background_error', {}),
  );
  await startApiWithCustody({
    database,
    createCache: () => {
      startupStage = 'cache';
      return createCacheAdapter(process.env, (incident) =>
        apiRuntimeLogger.emit('api.cache.adapter_unavailable', {
          operation: normalizeCacheOperation(incident.operation),
          errorKind: normalizeRuntimeErrorKind(incident.errorKind),
        }),
      );
    },
    createApp: async (_cache, closeCache) => {
      startupStage = 'database-connection';
      await database.checkConnection();
      startupStage = 'application-construction';
      return createApp(
        database,
        createAuth(database, authConfig),
        authConfig.origin,
        {
          closeCache,
          terminalPairingHmacSecret: authConfig.secret,
          webOwnerHmacSecret: authConfig.secret,
        },
      );
    },
    listen: async (app) => {
      app.enableShutdownHooks();
      startupStage = 'listen';
      await app.listen(config.port, config.host);
    },
    beforeDatabaseClose: async () => {},
    reportCleanup: (resource, error) =>
      apiRuntimeLogger.emit('api.runtime.cleanup_failed', {
        resource,
        errorKind: classifyRuntimeError(error),
      }),
  });
}
import { readStorytellerExecution } from '@offscreen/story-engine/storyteller';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createAuth } from './modules/auth/auth.js';
import { readAuthConfig } from './modules/auth/config.js';
import { createCacheAdapter } from '@offscreen/cache';
import {
  createStorySnapshotCache,
  readStorySnapshotCacheEnvironment,
} from '@offscreen/story-engine/stories/read-cache-options';
import { refuseLegacyDocumentModes } from './legacy-document-modes.js';
import { readD08Binding } from './application/config.js';
import type { FixtureLane } from './application/http/request-lane.js';
import { startApiWithCustody } from './bootstrap/startup-custody.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
  normalizeCacheOperation,
  normalizeCacheProjection,
  normalizeRuntimeErrorKind,
} from './runtime-logging.js';

let startupStage:
  | 'configuration'
  | 'cache'
  | 'database-connection'
  | 'application-construction'
  | 'listen' = 'configuration';

async function main() {
  refuseLegacyDocumentModes(process.env);
  const config = readConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  // Parsed once, before any database allocation; null keeps D08 disabled.
  const d08Binding = readD08Binding(process.env, authConfig);
  let d08Lane: FixtureLane | undefined;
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
    createApp: async (cache, closeCache) => {
      startupStage = 'database-connection';
      await database.checkConnection();
      startupStage = 'application-construction';
      return createApp(
        database,
        createAuth(database, authConfig),
        authConfig.origin,
        {
          databaseConfig,
          ...(d08Binding
            ? {
                d08Binding,
                onD08Lane: (lane: FixtureLane) => {
                  d08Lane = lane;
                },
              }
            : {}),
          terminalPairingHmacSecret: authConfig.secret,
          webOwnerHmacSecret: authConfig.secret,
          storytellerExecution: readStorytellerExecution(process.env),
          storySnapshotCache: createStorySnapshotCache(
            cache.store,
            readStorySnapshotCacheEnvironment(process.env),
          ),
          closeCache,
          onCacheIncident: (incident) =>
            apiRuntimeLogger.emit('api.cache.read_fallback', {
              operation: normalizeCacheOperation(incident.operation),
              projection: normalizeCacheProjection(incident.projection),
              errorKind: normalizeRuntimeErrorKind(incident.errorKind),
            }),
        },
      );
    },
    listen: async (app) => {
      app.enableShutdownHooks();
      startupStage = 'listen';
      await app.listen(config.port, config.host);
    },
    beforeDatabaseClose: async () => {
      const lane = d08Lane;
      if (lane === undefined) return;
      await lane.drain();
      apiRuntimeLogger.emit('api.d08.database_close_begin', { path: 'fallback' });
    },
    reportCleanup: (resource, error) =>
      apiRuntimeLogger.emit('api.runtime.cleanup_failed', {
        resource,
        errorKind: classifyRuntimeError(error),
      }),
  });
}

void main().catch((error) => {
  apiRuntimeLogger.emit('api.runtime.startup_failed', {
    stage: startupStage,
    errorKind: classifyRuntimeError(error),
  });
  process.exitCode = 1;
});
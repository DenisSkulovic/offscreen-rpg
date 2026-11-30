import { readStorytellerExecution } from '@offscreen/story-engine/storyteller';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createAuth } from './modules/auth/auth.js';
import { readAuthConfig } from './modules/auth/config.js';
import {
  classifyRuntimeError,
  writeRuntimeLog,
} from '@offscreen/runtime-logging';
import { createCacheAdapter } from '@offscreen/cache';
import {
  createStorySnapshotCache,
  readStorySnapshotCacheEnvironment,
} from '@offscreen/story-engine/stories/read-cache-options';
import {
  createDocumentStoreFromEnv,
  S3DocumentStore,
} from '@offscreen/documents';
import { resolveStartupDefaultRules } from './default-rules-startup.js';
import { readD08Binding } from './application/config.js';
import type { FixtureLane } from './application/http/request-lane.js';
import { startApiWithCustody } from './bootstrap/startup-custody.js';

let startupStage = 'configuration';

async function main() {
  const config = readConfig(process.env);
  const authConfig = readAuthConfig(process.env);
  // Parsed once, before any database allocation; null keeps D08 disabled.
  const d08Binding = readD08Binding(process.env, authConfig);
  let d08Lane: FixtureLane | undefined;
  const databaseConfig = readDatabaseConfig(process.env);
  const database = createDatabase(databaseConfig, () =>
    writeRuntimeLog({
      level: 'error',
      event: 'api.database.background_error',
      message: 'API database connection failed outside a request.',
      service: 'api',
    }),
  );
  await startApiWithCustody({
    database,
    createCache: () => {
      startupStage = 'cache';
      return createCacheAdapter(process.env, (incident) =>
        writeRuntimeLog({
          level: 'warn',
          event: 'api.cache.adapter_unavailable',
          message:
            'Optional Redis cache operation failed; database reads remain authoritative.',
          service: 'api',
          correlation: { operation: incident.operation },
          errorKind: incident.errorKind,
        }),
      );
    },
    createApp: async (cache, closeCache) => {
      startupStage = 'database-connection';
      await database.checkConnection();
      startupStage = 'document-store';
      const documentStore = createDocumentStoreFromEnv(process.env);
      if (documentStore instanceof S3DocumentStore) {
        await documentStore.requireBucket();
      }
      startupStage = 'default-rules';
      const defaultRules = await resolveStartupDefaultRules(
        documentStore,
        process.env,
      );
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
          ...(documentStore ? { documentStore } : {}),
          ...(defaultRules ? { defaultRules } : {}),
          terminalPairingHmacSecret: authConfig.secret,
          webOwnerHmacSecret: authConfig.secret,
          storytellerExecution: readStorytellerExecution(process.env),
          storySnapshotCache: createStorySnapshotCache(
            cache.store,
            readStorySnapshotCacheEnvironment(process.env),
          ),
          closeCache,
          onCacheIncident: (incident) =>
            writeRuntimeLog({
              level: 'warn',
              event: 'api.cache.read_fallback',
              message:
                'Cached projection was unavailable; PostgreSQL fallback is in use.',
              service: 'api',
              correlation: {
                operation: incident.operation,
                projection: incident.projection,
              },
              errorKind: incident.errorKind,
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
      try {
        writeRuntimeLog({
          level: 'info',
          event: 'api.d08.database_close_begin',
          message: 'D08 fixture lane drained; closing the database.',
          service: 'api',
          correlation: { path: 'fallback' },
        });
      } catch {
        /* diagnostics must not block the actual close */
      }
    },
    reportCleanup: (resource, error) =>
      writeRuntimeLog({
        level: 'error',
        event: 'api.runtime.cleanup_failed',
        message: 'API startup cleanup failed for an acquired resource.',
        correlation: { resource },
        service: 'api',
        errorKind: classifyRuntimeError(error),
      }),
  });
}

void main().catch((error) => {
  writeRuntimeLog({
    level: 'error',
    event: 'api.runtime.startup_failed',
    message: 'API startup failed at the reported initialization stage.',
    correlation: { stage: startupStage },
    service: 'api',
    errorKind: classifyRuntimeError(error),
  });
  process.exitCode = 1;
});

// Composition only: builds the clients Story Play needs and hands them to its Activities.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRedisClient } from '@offscreen/cache';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import {
  createModelServices,
  type GenerationScript,
  type ModelServices,
  type TransportConfig,
  type WireScript,
} from '@offscreen/models/execution';
import { createObjectStorage } from '@offscreen/object-storage';
import {
  composeStoryPlayConfig,
  type Mode,
  type StoryPlayConfig,
} from '@offscreen/story-play';
import { checkTransportSuppliers } from '@offscreen/story-play/schemas';
import { PreviewPublisherClient } from '@offscreen/story-play/inspection';
import {
  createStoryPlayWorkerServices,
  lookupExecutionWith,
  toWriterModels,
  providerRouting,
  startAttemptWith,
  startIllustrationWith,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import { ConfigurationError, type WorkerConfig } from '../config/env.schema.js';
import { storyPlayWorkload } from './story-play-workload.js';

/** Bounds of one provider exchange; the request bound exceeds the step input bound. */
const EXCHANGE = {
  maxRequestBytes: 2 * 1024 * 1024,
  maxResponseBytes: 8 * 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
} as const;
const STREAM_CAPS = {
  events: 200_000,
  textUnits: 1024 * 1024,
  metadataBytes: 2 * 1024 * 1024,
  rawBytes: EXCHANGE.maxResponseBytes,
};
const SEND_PATH = '/chat/completions';

/** Configuration validation guarantees these; a missing one is a startup error. */
function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) {
    throw new ConfigurationError(`Invalid Worker configuration: ${name}`);
  }
  return value;
}

function liveTransport(config: WorkerConfig): TransportConfig {
  const liveRoute = required(config.writerRoutes.live, 'WRITER_ROUTES');
  return {
    ...EXCHANGE,
    kind: 'live',
    baseURL: liveRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    apiKey: required(config.MODELS_API_KEY, 'MODELS_API_KEY'),
  };
}

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

/** A configured module answers a request with a `Response`, and a generation id with the provider's record (WRK-50). */
function asResponse(result: unknown): Response {
  if (!(result instanceof Response)) {
    throw new ConfigurationError(
      'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
    );
  }
  return result;
}

function scriptFromModule(
  value: unknown,
): { script: WireScript; generation: GenerationScript } | undefined {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('script' in value) ||
    !('generation' in value)
  ) {
    return undefined;
  }
  const { script, generation } = value;
  if (!isCallable(script) || !isCallable(generation)) {
    return undefined;
  }
  return {
    script: async (wire) => asResponse(await script(wire)),
    generation: async (id) => asResponse(await generation(id)),
  };
}

async function scriptedTransport(
  config: WorkerConfig,
): Promise<TransportConfig> {
  let scripted: ReturnType<typeof scriptFromModule>;
  try {
    const loaded: unknown = await import(
      pathToFileURL(
        resolve(required(config.MODELS_SCRIPT_MODULE, 'MODELS_SCRIPT_MODULE')),
      ).href
    );
    scripted = scriptFromModule(loaded);
  } catch {
    // Refused below.
  }
  if (scripted === undefined) {
    throw new ConfigurationError(
      'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
    );
  }
  const scriptedRoute = required(config.writerRoutes.scripted, 'WRITER_ROUTES');
  return {
    ...EXCHANGE,
    kind: 'scripted',
    baseURL: scriptedRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    ...scripted,
  };
}

function modelServicesFor(
  mode: Mode,
  transport: TransportConfig,
  config: WorkerConfig,
): ModelServices {
  const route = required(config.writerRoutes[mode], 'WRITER_ROUTES');
  return createModelServices({
    transport,
    model: route.modelId,
    routing: providerRouting(route, mode),
    caps: STREAM_CAPS,
  });
}

/** The models of this Worker's routes; a route naming a supplier other than its transport's stops it before any work (SP-203). */
async function modelsFor(config: WorkerConfig) {
  const models: Partial<Record<Mode, ModelServices>> = {};
  if (config.writerRoutes.live) {
    models.live = modelServicesFor('live', liveTransport(config), config);
  }
  if (config.writerRoutes.scripted) {
    const transport = await scriptedTransport(config);
    models.scripted = modelServicesFor('scripted', transport, config);
  }
  try {
    checkTransportSuppliers(config.writerRoutes, {
      ...(models.live && { live: models.live.charges }),
      ...(models.scripted && { scripted: models.scripted.charges }),
    });
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: WRITER_ROUTES (${error instanceof Error ? error.message : 'supplier'})`,
    );
  }
  const { live, scripted } = models;
  return {
    steps: {
      ...(live && { live: live.steps }),
      ...(scripted && { scripted: scripted.steps }),
    },
    suppliers: Object.values(models).map((model) => model.charges),
  };
}

/** The database package's refusal names variables only, so it is safe to print. */
function databaseSettings(env: Record<string, string | undefined>) {
  try {
    return readDatabaseConfig(env, 'worker-story-play');
  } catch (error) {
    throw new ConfigurationError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** The cache client and the development previews' own client, each connecting in the background (WRK-52). */
function openRedis(
  config: WorkerConfig,
  log: (message: string, error?: unknown) => void,
) {
  const cache =
    config.REDIS_URL === undefined
      ? undefined
      : createRedisClient(config.REDIS_URL, () => {
          log('redis error');
        });
  cache?.connect().catch(() => {
    log('redis connection error');
  });
  // Development previews travel on their own Redis user, never on the cache's (WRK-52).
  const previews =
    config.PREVIEW_REDIS_URL === undefined
      ? undefined
      : createRedisClient(config.PREVIEW_REDIS_URL, () => {
          log('redis error');
        });
  previews?.connect().catch(() => {
    log('redis connection error');
  });
  return { cache, previews };
}

export async function createStoryPlayRole(
  env: Record<string, string | undefined>,
  config: WorkerConfig,
  log: (message: string, error?: unknown) => void,
  attemptEnded: NonNullable<StoryPlayConfig['attemptEnded']>,
) {
  const databaseConfig = databaseSettings(env);
  const models = await modelsFor(config);
  const objects = createObjectStorage(config.objectStorage);
  const dataConverter = createDataConverter({
    keyRing: config.PAYLOAD_CODEC_KEYS,
    claimCheck: {
      storage: objects,
      namespace: config.TEMPORAL_NAMESPACE,
    },
  });
  const connection = await Connection.connect({
    address: config.TEMPORAL_ADDRESS,
  });
  const client = new Client({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    dataConverter,
  });
  const database = withPoolMetrics(
    createDatabase(databaseConfig, () => {
      log('database connection error');
    }),
    'runtime',
  );
  const { cache, previews } = openRedis(config, log);
  const publisher = previews && new PreviewPublisherClient(previews);
  const storyPlay = composeStoryPlayConfig({
    db: database.db,
    deployment:
      config.OFFSCREEN_DEPLOYMENT === 'development-poc'
        ? 'development'
        : 'release',
    routes: config.writerRoutes,
    startAttempt: startAttemptWith(client, config.TEMPORAL_TASK_QUEUE),
    lookupExecution: lookupExecutionWith(client),
    ...(publisher && {
      preview: (attemptId: string, text: string) =>
        publisher.publish(attemptId, text),
    }),
    attemptEnded,
    illustrations: {
      storage: objects,
      startIllustration: startIllustrationWith(
        client,
        config.TEMPORAL_TASK_QUEUE,
      ),
    },
    suppliers: models.suppliers,
    // Content-free and best effort (SP-180).
    notify: (storyId) =>
      cache?.publish(`story:${storyId}:hint`, '1').then(
        () => undefined,
        () => undefined,
      ),
  });
  const services = createStoryPlayWorkerServices(
    storyPlay,
    toWriterModels(config.writerRoutes, models.steps),
  );

  return {
    dataConverter,
    ...storyPlayWorkload({
      client,
      taskQueue: config.TEMPORAL_TASK_QUEUE,
      services,
    }),
    checkReady: () => database.checkConnection(),
    async close(): Promise<void> {
      cache?.destroy();
      previews?.destroy();
      await connection.close();
      await database.close();
      objects.destroy();
    },
  };
}

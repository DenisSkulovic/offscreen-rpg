// Composition only: builds the clients Story Play needs and hands them to its Activities.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRedisClient } from '@offscreen/cache';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  startAgentTracing,
  type AgentTracing,
} from '@offscreen/observability/agent-tracing';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import {
  createStepInvoker,
  createTransport,
  lookupOpenRouterGeneration,
  type OpenRouterGenerationLookupInput,
  type WireScript,
} from '@offscreen/models/execution';
import { createObjectStorage } from '@offscreen/object-storage';
import {
  ensureReconcileSchedule,
  openRouterProviderRouting,
} from '@offscreen/story-play/execution';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import {
  createActivities,
  storyTraceVocabulary,
  type ActivityReport,
} from '@offscreen/story-play/activities';
import { createHintPublisher } from '@offscreen/story-play/progress';
import { installPreviewPublisher } from '@offscreen/story-play/inspection';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import { ConfigurationError, type WorkerConfig } from '../config/env.schema.js';

/** Bounds of one provider exchange; the request bound exceeds the step input bound. */
const EXCHANGE = {
  maxRequestBytes: 2 * 1024 * 1024,
  maxResponseBytes: 8 * 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
} as const;
const STREAM_CAPS = {
  events: 200_000,
  textUnits: 1024 * 1024,
  metadataBytes: 512 * 1024,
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

async function liveTransport(config: WorkerConfig) {
  const liveRoute = required(config.writerRoutes.live, 'WRITER_ROUTES');
  return createTransport({
    ...EXCHANGE,
    kind: 'live',
    baseURL: liveRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    apiKey: required(config.MODELS_API_KEY, 'MODELS_API_KEY'),
  });
}

function isCallable(value: unknown): value is (wire: Uint8Array) => unknown {
  return typeof value === 'function';
}

/** A configured module is `unknown` until it exports a function that returns a `Response`. */
function scriptFromModule(value: unknown): WireScript | undefined {
  if (typeof value !== 'object' || value === null || !('script' in value)) {
    return undefined;
  }
  const { script } = value;
  if (!isCallable(script)) {
    return undefined;
  }
  return async (wire) => {
    const result: unknown = await script(wire);
    if (!(result instanceof Response)) {
      throw new ConfigurationError(
        'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
      );
    }
    return result;
  };
}

async function scriptedTransport(config: WorkerConfig) {
  let script: WireScript | undefined;
  try {
    const loaded: unknown = await import(
      pathToFileURL(
        resolve(required(config.MODELS_SCRIPT_MODULE, 'MODELS_SCRIPT_MODULE')),
      ).href
    );
    script = scriptFromModule(loaded);
  } catch {
    // Refused below.
  }
  if (script === undefined) {
    throw new ConfigurationError(
      'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
    );
  }
  const scriptedRoute = required(config.writerRoutes.scripted, 'WRITER_ROUTES');
  return createTransport({
    ...EXCHANGE,
    kind: 'scripted',
    baseURL: scriptedRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    script,
  });
}

function invokerFor(
  transportMode: ExecutionMode,
  transport: Awaited<ReturnType<typeof createTransport>>,
  config: WorkerConfig,
) {
  if (transportMode === 'live') {
    const live = required(config.writerRoutes.live, 'WRITER_ROUTES');
    return createStepInvoker({
      transport,
      model: live.modelId,
      routing: openRouterProviderRouting(live),
      caps: STREAM_CAPS,
    });
  }
  const route = required(config.writerRoutes.scripted, 'WRITER_ROUTES');
  return createStepInvoker({
    transport,
    model: route.modelId,
    routing: {
      only: [route.providerId],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: STREAM_CAPS,
  });
}

/** The database package's refusal names variables only, so it is safe to print. */
function databaseSettings() {
  try {
    return readDatabaseConfig(process.env, 'worker-story-play');
  } catch (error) {
    throw new ConfigurationError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

export async function createStoryPlayRole(
  config: WorkerConfig,
  log: (message: string, error?: unknown) => void,
  reportActivity: (report: ActivityReport) => void,
  // Replaced only by tests.
  startTracing: typeof startAgentTracing = startAgentTracing,
) {
  const databaseConfig = databaseSettings();
  const invokers: Partial<
    Record<ExecutionMode, ReturnType<typeof createStepInvoker>>
  > = {};
  if (config.writerRoutes.live) {
    invokers.live = invokerFor('live', await liveTransport(config), config);
  }
  if (config.writerRoutes.scripted) {
    invokers.scripted = invokerFor(
      'scripted',
      await scriptedTransport(config),
      config,
    );
  }
  const generationLookup = config.writerRoutes.live
    ? (input: OpenRouterGenerationLookupInput) =>
        lookupOpenRouterGeneration(
          { apiKey: required(config.MODELS_API_KEY, 'MODELS_API_KEY') },
          input,
        )
    : undefined;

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

  const redisFor = (url: string | undefined) => {
    if (url === undefined) {
      return undefined;
    }
    const redis = createRedisClient(url, () => {
      log('redis error');
    });
    void redis.connect().catch(() => {
      log('redis connection error');
    });
    return redis;
  };
  const cache = redisFor(config.REDIS_URL);
  const previewCache = redisFor(config.PREVIEW_REDIS_URL);
  const hints = cache && createHintPublisher(cache);
  // Stays unset when tracing is off or could not start; nothing else changes then.
  let tracing: AgentTracing | undefined;
  const modelNames = (['live', 'scripted'] as const)
    .map((mode) => config.writerRoutes[mode]?.modelId)
    .filter((name): name is string => name !== undefined);

  return {
    dataConverter,
    workflowsPath: fileURLToPath(
      import.meta.resolve('@offscreen/story-play/workflows'),
    ),
    activities: createActivities({
      db: database.db,
      client,
      taskQueue: config.TEMPORAL_TASK_QUEUE,
      log,
      reportActivity,
      traceActivity: (trace) => tracing?.record(trace),
      authority: config.authority,
      invokers,
      ...(generationLookup !== undefined && { generationLookup }),
      ...(hints && {
        hints: { storyChanged: (storyId) => hints.publish(storyId) },
      }),
      preview: installPreviewPublisher(database.db, config, previewCache),
    }),
    async start(): Promise<void> {
      await ensureReconcileSchedule(client, config.TEMPORAL_TASK_QUEUE);
      // Agent traces go to the development trace store only.
      if (config.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
        return;
      }
      try {
        tracing = startTracing({
          endpoint: config.AGENT_TRACING_ENDPOINT,
          apiKey: config.AGENT_TRACING_API_KEY,
          serviceName: 'game-worker',
          projectName: 'offscreen-development',
          vocabulary: storyTraceVocabulary(modelNames),
          onDiagnostic: (code) => {
            log(code);
          },
        });
      } catch {
        log('agent_tracing_start_failed');
      }
    },
    checkReady: () => database.checkConnection(),
    async close(): Promise<void> {
      try {
        cache?.destroy();
        previewCache?.destroy();
        await connection.close();
        await database.close();
        objects.destroy();
      } finally {
        // Bounded by the tracer; a slow or failed export is reported, never thrown.
        await tracing?.shutdown();
      }
    },
  };
}

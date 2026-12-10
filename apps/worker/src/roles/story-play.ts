// Composition only: builds the clients Story Play needs and hands them to its Activities.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { S3Client } from '@aws-sdk/client-s3';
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
  type ScriptedTransportConfig,
} from '@offscreen/models/execution';
import { S3ObjectStorage } from '@offscreen/object-storage';
import {
  ensureReconcileSchedule,
  openRouterProviderRouting,
  type LiveWriterRouteConfiguration,
} from '@offscreen/story-play/execution';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import {
  createActivities,
  type ActivityReport,
} from '@offscreen/story-play/activities';
import { createHintPublisher } from '@offscreen/story-play/progress';
import { installPreviewPublisher } from '@offscreen/story-play/inspection';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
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

async function scriptedTransport(config: WorkerConfig) {
  let loaded: { script?: ScriptedTransportConfig['script'] } = {};
  try {
    loaded = await import(
      pathToFileURL(
        resolve(required(config.MODELS_SCRIPT_MODULE, 'MODELS_SCRIPT_MODULE')),
      ).href
    );
  } catch {
    // Refused below.
  }
  if (typeof loaded.script !== 'function') {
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
    script: loaded.script,
  });
}

function invokerFor(
  transportMode: ExecutionMode,
  transport: Awaited<ReturnType<typeof createTransport>>,
  config: WorkerConfig,
) {
  const route = required(config.writerRoutes[transportMode], 'WRITER_ROUTES');
  const routing =
    transportMode === 'live'
      ? openRouterProviderRouting(route as LiveWriterRouteConfiguration)
      : {
          only: [route.providerId],
          allow_fallbacks: false,
          require_parameters: true,
          data_collection: 'deny',
          zdr: true,
        };
  return createStepInvoker({
    transport,
    model: route.modelId,
    routing,
    caps: STREAM_CAPS,
  });
}

const TRACING_SHUTDOWN_MS = 3_000;

/** Best effort: a slow or broken tracer never holds up or fails the Worker's shutdown. */
async function shutDownTracing(
  tracing: AgentTracing,
  log: (message: string) => void,
): Promise<void> {
  let deadline: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      tracing.shutdown(),
      new Promise((_, reject) => {
        deadline = setTimeout(() => {
          reject(new Error('tracing shutdown timed out'));
        }, TRACING_SHUTDOWN_MS);
      }),
    ]);
  } catch {
    log('agent_tracing_shutdown_failed');
  } finally {
    clearTimeout(deadline);
  }
}

/** The database package's refusal names variables only, so it is safe to print. */
function databaseSettings() {
  try {
    return readDatabaseConfig(process.env, 'worker-story-play');
  } catch (error) {
    throw new ConfigurationError((error as Error).message);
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

  const s3 = new S3Client({
    region: config.OBJECT_STORAGE_REGION,
    forcePathStyle: config.OBJECT_STORAGE_FORCE_PATH_STYLE === 'true',
    ...(config.OBJECT_STORAGE_ENDPOINT === undefined
      ? {}
      : { endpoint: config.OBJECT_STORAGE_ENDPOINT }),
  });
  const dataConverter = createDataConverter({
    keyRing: new KeyRing(config.PAYLOAD_CODEC_KEYS),
    claimCheck: {
      storage: new S3ObjectStorage({
        client: s3,
        bucket: config.OBJECT_STORAGE_BUCKET,
        ...(config.OBJECT_STORAGE_PREFIX === undefined
          ? {}
          : { prefix: config.OBJECT_STORAGE_PREFIX }),
      }),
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
      try {
        tracing = startTracing({
          deployment: config.OFFSCREEN_DEPLOYMENT,
          endpoint: config.AGENT_TRACING_ENDPOINT,
          apiKey: config.AGENT_TRACING_API_KEY,
          modelNames,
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
        s3.destroy();
      } finally {
        if (tracing) {
          await shutDownTracing(tracing, log);
        }
      }
    },
  };
}

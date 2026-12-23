import { createRedisClient } from '@offscreen/cache';
import { createDatabase } from '@offscreen/db';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import {
  createModelServices,
  type ModelServices,
} from '@offscreen/models/execution';
import { createObjectStorage } from '@offscreen/object-storage';
import {
  composeStoryPlayConfig,
  type Mode,
  type StoryPlayConfig,
} from '@offscreen/story-play';
import { PreviewPublisherClient } from '@offscreen/story-play/inspection';
import {
  createStoryPlayWorkerServices,
  StoryWorkflowClient,
  toWriterModels,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import type { WorkerConfig } from '../config/env.schema.js';
import type { HostedRole } from '../host/queue/task-queue.types.js';
import type { AttemptEnded, RoleLog } from '../host/worker-host.types.js';
import { ScriptModuleClient } from './script-module.client.js';
import {
  checkSuppliers,
  readDatabaseSettings,
  toLiveTransport,
  toModelOptions,
  toScriptedTransport,
} from './story-play-settings.rules.js';
import { createStoryPlayWorkload } from './story-play-workload.module.js';

/** The models of this Worker's routes. */
async function createModels(config: WorkerConfig) {
  const { writerRoutes } = config;
  const models: Partial<Record<Mode, ModelServices>> = {};
  if (writerRoutes.live) {
    models.live = createModelServices(
      toModelOptions('live', toLiveTransport(config), config),
    );
  }
  if (writerRoutes.scripted) {
    const answers = await new ScriptModuleClient().load(
      config.MODELS_SCRIPT_MODULE,
    );
    models.scripted = createModelServices(
      toModelOptions('scripted', toScriptedTransport(config, answers), config),
    );
  }
  const { live, scripted } = models;
  checkSuppliers(writerRoutes, {
    ...(live && { live: live.charges }),
    ...(scripted && { scripted: scripted.charges }),
  });
  return {
    steps: {
      ...(live && { live: live.steps }),
      ...(scripted && { scripted: scripted.steps }),
    },
    suppliers: Object.values(models).map((model) => model.charges),
  };
}

/** The cache client and the development previews' own client, each connecting in the background (WRK-52). */
function openRedis(config: WorkerConfig, log: RoleLog) {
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

/** Every connection the role holds, opened in this order; Temporal's is the only one waited for. */
async function openResources(
  databaseConfig: ReturnType<typeof readDatabaseSettings>,
  config: WorkerConfig,
  log: RoleLog,
) {
  const objects = createObjectStorage(config.objectStorage);
  const dataConverter = createDataConverter({
    keyRing: config.PAYLOAD_CODEC_KEYS,
    claimCheck: { storage: objects, namespace: config.TEMPORAL_NAMESPACE },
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
  return {
    objects,
    dataConverter,
    client,
    database,
    cache,
    previews,
    async close(): Promise<void> {
      cache?.destroy();
      previews?.destroy();
      await connection.close();
      await database.close();
      objects.destroy();
    },
  };
}

type Resources = Awaited<ReturnType<typeof openResources>>;

/** Story Play's settings over the role's connections. */
function createStoryPlayConfig(
  { objects, database, cache, previews }: Resources,
  config: WorkerConfig,
  told: Pick<StoryPlayConfig, 'suppliers'> & {
    readonly workflows: StoryWorkflowClient;
    readonly attemptEnded: AttemptEnded;
  },
): StoryPlayConfig {
  const { workflows, attemptEnded, suppliers } = told;
  const publisher = previews && new PreviewPublisherClient(previews);
  return composeStoryPlayConfig({
    db: database.db,
    deployment:
      config.OFFSCREEN_DEPLOYMENT === 'development-poc'
        ? 'development'
        : 'release',
    routes: config.writerRoutes,
    startAttempt: (attemptId) => workflows.startAttempt(attemptId),
    lookupExecution: (attempt) => workflows.lookupExecution(attempt),
    ...(publisher && {
      preview: (attemptId: string, text: string) =>
        publisher.publish(attemptId, text),
    }),
    attemptEnded,
    illustrations: {
      storage: objects,
      startIllustration: (job) => workflows.startIllustration(job),
    },
    suppliers,
    // Content-free and best effort (SP-180).
    notify: (storyId) =>
      cache?.publish(`story:${storyId}:hint`, '1').then(
        () => undefined,
        () => undefined,
      ),
  });
}

/** Refuses its settings before it opens anything. */
export async function createStoryPlayRole(
  env: Record<string, string | undefined>,
  config: WorkerConfig,
  log: RoleLog,
  attemptEnded: AttemptEnded,
): Promise<HostedRole> {
  const databaseConfig = readDatabaseSettings(env);
  const { steps, suppliers } = await createModels(config);
  const resources = await openResources(databaseConfig, config, log);
  const { client, database, dataConverter } = resources;
  const workflows = new StoryWorkflowClient(client, config.TEMPORAL_TASK_QUEUE);
  const storyPlay = createStoryPlayConfig(resources, config, {
    workflows,
    attemptEnded,
    suppliers,
  });
  const services = createStoryPlayWorkerServices(
    storyPlay,
    toWriterModels(config.writerRoutes, steps),
  );
  return {
    dataConverter,
    ...createStoryPlayWorkload({ workflows, services }),
    checkReady: () => database.checkConnection(),
    close: () => resources.close(),
  };
}

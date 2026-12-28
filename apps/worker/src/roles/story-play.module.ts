import { createDatabase } from '@offscreen/db';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import {
  createModelServices,
  type ModelServices,
} from '@offscreen/models/execution';
import { createObjectStorage } from '@offscreen/object-storage';
import { type Mode } from '@offscreen/story-play';
import {
  createStoryPlayWorkerServices,
  createStoryWorkflowClient,
  toWriterModels,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import { isRelease } from '../config/env.rules.js';
import type { WorkerConfig } from '../config/env.schema.js';
import type { HostedRole } from '../host/queue/task-queue.types.js';
import type { RoleLog, RoleReports } from '../host/worker-host.types.js';
import { HistoryRetentionClient } from './history-retention.client.js';
import { checkHistoryRetention } from './history-retention.rules.js';
import { ScriptModuleClient } from './script-module.client.js';
import { StoryNoticesClient } from './story-notices.client.js';
import { toStoryPlayConfig } from './story-play-config.mapper.js';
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
  const notices = new StoryNoticesClient(config, log);
  return {
    objects,
    dataConverter,
    client,
    database,
    notices,
    async close(): Promise<void> {
      notices.close();
      await connection.close();
      await database.close();
      objects.destroy();
    },
  };
}

/** WRK-70: in a release, Temporal itself must report the declared retention. */
async function confirmHistoryRetention(
  config: WorkerConfig,
  client: Client,
): Promise<void> {
  if (!isRelease(config)) {
    return;
  }
  const retention = new HistoryRetentionClient(
    client.connection,
    config.TEMPORAL_NAMESPACE,
    config.HEALTH_READY_TIMEOUT_MS,
  );
  checkHistoryRetention(
    config.TEMPORAL_HISTORY_RETENTION,
    await retention.read(),
  );
}

/**
 * Refuses its settings before it opens anything, and after that only what Temporal itself must
 * answer. A Temporal that cannot be asked fails the start, as a connection to it does.
 */
export async function createStoryPlayRole(
  env: Record<string, string | undefined>,
  config: WorkerConfig,
  { log, attemptEnded, logger }: RoleReports,
): Promise<HostedRole> {
  const databaseConfig = readDatabaseSettings(env);
  const { steps, suppliers } = await createModels(config);
  const resources = await openResources(databaseConfig, config, log);
  const { client, database, dataConverter } = resources;
  await confirmHistoryRetention(config, client);
  const workflows = createStoryWorkflowClient(
    client,
    config.TEMPORAL_TASK_QUEUE,
  );
  const storyPlay = toStoryPlayConfig({
    db: database.db,
    storage: resources.objects,
    settings: config,
    workflows,
    notices: resources.notices,
    suppliers,
    attemptEnded,
    logger,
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

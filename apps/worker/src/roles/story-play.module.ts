import { createAccountClosures } from '@offscreen/authn';
import { createDatabase } from '@offscreen/db';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import { TemporalStartCalls } from '@offscreen/observability/temporal-starts';
import {
  createModelServices,
  type ModelServices,
  type ModelServicesConfig,
} from '@offscreen/models/execution';
import { createObjectStorage } from '@offscreen/object-storage';
import { type Mode } from '@offscreen/story-play';
import {
  createStoryPlayWorkerServices,
  createStoryWorkflowClient,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import { isRelease } from '../config/env.rules.js';
import type { StoryPlaySettings } from '../config/env.schema.js';
import type { TaskQueueService } from '../host/queue/task-queue.service.js';
import { CannotReachError } from '../host/startup.errors.js';
import type {
  HostedRole,
  RoleLog,
  RoleReports,
} from '../host/worker-host.types.js';
import { HistoryRetentionClient } from './history-retention.client.js';
import { readDatabaseSettings } from './database-settings.rules.js';
import { checkHistoryRetention } from './history-retention.rules.js';
import { ScriptModuleClient } from './script-module.client.js';
import { StoryNoticesClient } from './story-notices.client.js';
import { toStoryPlayConfig } from './story-play-config.mapper.js';
import { acceptRoute, requireSetting } from './story-play-settings.rules.js';
import { createStoryPlayWorkload } from './story-play-workload.module.js';
import { StoryTracesClient } from './story-traces.client.js';

/** The model of a route, made by Models from its settings. */
const createRouteModels = (
  mode: Mode,
  { settings, transport }: Pick<ModelServicesConfig, 'settings' | 'transport'>,
) => acceptRoute(mode, () => createModelServices({ settings, transport }));

/** The models of each configured route, made by Models from its settings with the key or the script. */
export async function createModels(
  config: Pick<
    StoryPlaySettings,
    'writerRoutes' | 'MODELS_API_KEY' | 'MODELS_SCRIPT_MODULE'
  >,
) {
  const { live, scripted } = config.writerRoutes;
  const writers: Partial<Record<Mode, ModelServices>> = {};
  if (live) {
    const apiKey = requireSetting(config.MODELS_API_KEY, 'MODELS_API_KEY');
    writers.live = createRouteModels('live', {
      settings: live,
      transport: { kind: 'live', apiKey },
    });
  }
  if (scripted) {
    const answers = await new ScriptModuleClient().load(
      config.MODELS_SCRIPT_MODULE,
    );
    writers.scripted = createRouteModels('scripted', {
      settings: scripted,
      transport: { kind: 'scripted', ...answers },
    });
  }
  return writers;
}

const failTemporal = (error: unknown): never => {
  throw new CannotReachError('temporal', error);
};

/** Every connection the role holds, opened in this order; Temporal's is the only one waited for. */
async function openResources(
  databaseConfig: ReturnType<typeof readDatabaseSettings>,
  config: StoryPlaySettings,
  log: RoleLog,
) {
  const objects = createObjectStorage(config.objectStorage);
  const dataConverter = createDataConverter({
    keyRing: config.PAYLOAD_CODEC_KEYS,
    claimCheck: { storage: objects, namespace: config.TEMPORAL_NAMESPACE },
  });
  const connection = await Connection.connect({
    address: config.TEMPORAL_ADDRESS,
  }).catch(failTemporal);
  const client = new Client({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    dataConverter,
    interceptors: { workflow: [new TemporalStartCalls()] },
  });
  const database = withPoolMetrics(
    createDatabase(databaseConfig, () => {
      log('database connection error');
    }),
    'runtime',
  );
  const notices = new StoryNoticesClient(config, log);
  const traces = new StoryTracesClient(config, log);
  return {
    objects,
    dataConverter,
    client,
    database,
    notices,
    traces,
    async close(): Promise<void> {
      try {
        notices.close();
        await connection.close();
        await database.close();
        objects.destroy();
      } finally {
        // Also when another close fails, so that the attempts that ended are sent (WRK-55).
        await traces.close();
      }
    },
  };
}

/** WRK-70: in a release, Temporal itself must report the declared retention. */
async function confirmHistoryRetention(
  config: StoryPlaySettings,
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
    await retention.read().catch(failTemporal),
  );
}

/**
 * Refuses its settings before it opens anything, and after that only what Temporal itself must
 * answer. A Temporal that cannot be asked fails the start, as a connection to it does.
 */
export async function createStoryPlayRole(
  env: Record<string, string | undefined>,
  config: StoryPlaySettings,
  { log, logger }: RoleReports,
  createQueue: () => TaskQueueService,
): Promise<HostedRole> {
  const databaseConfig = readDatabaseSettings(env, 'worker-story-play');
  const writers = await createModels(config);
  const resources = await openResources(databaseConfig, config, log);
  const { client, database, dataConverter, traces } = resources;
  await confirmHistoryRetention(config, client);
  const workflows = createStoryWorkflowClient(
    client,
    config.TEMPORAL_TASK_QUEUE,
  );
  const storyPlay = toStoryPlayConfig({
    db: database.db,
    closures: createAccountClosures(database.db),
    storage: resources.objects,
    settings: config,
    workflows,
    notices: resources.notices,
    recordAttempt: traces.record,
    logger,
  });
  const services = createStoryPlayWorkerServices(storyPlay, writers);
  const { start, ...workload } = createStoryPlayWorkload({
    workflows,
    services,
  });
  return {
    openSource: async () => {
      const queue = createQueue();
      await queue.open({ ...workload, dataConverter });
      return queue;
    },
    start,
    checkReady: () => database.checkConnection(),
    close: () => resources.close(),
  };
}

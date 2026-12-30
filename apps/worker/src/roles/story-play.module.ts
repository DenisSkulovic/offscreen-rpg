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
  toDescriberSettings,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import { isRelease } from '../config/env.rules.js';
import type { WorkerConfig } from '../config/env.schema.js';
import type { HostedRole } from '../host/queue/task-queue.types.js';
import { CannotReachError } from '../host/startup.errors.js';
import type { RoleLog, RoleReports } from '../host/worker-host.types.js';
import { HistoryRetentionClient } from './history-retention.client.js';
import { checkHistoryRetention } from './history-retention.rules.js';
import { ScriptModuleClient } from './script-module.client.js';
import { StoryNoticesClient } from './story-notices.client.js';
import { toStoryPlayConfig } from './story-play-config.mapper.js';
import {
  acceptRoute,
  readDatabaseSettings,
  requireSetting,
} from './story-play-settings.rules.js';
import { createStoryPlayWorkload } from './story-play-workload.module.js';

type RouteModels = Partial<Record<Mode, ModelServices>>;

/** The models of a route: the one that writes, and the same one as it describes a scene (SP-357). */
const createRouteModels = (
  mode: Mode,
  { settings, transport }: Pick<ModelServicesConfig, 'settings' | 'transport'>,
) =>
  acceptRoute(mode, () => ({
    writer: createModelServices({ settings, transport }),
    describer: createModelServices({
      settings: toDescriberSettings(settings),
      transport,
    }),
  }));

/** The models of each configured route, made by Models from its settings with the key or the script. */
async function createModels(config: WorkerConfig) {
  const { live, scripted } = config.writerRoutes;
  const writers: RouteModels = {};
  const describers: RouteModels = {};
  if (live) {
    const apiKey = requireSetting(config.MODELS_API_KEY, 'MODELS_API_KEY');
    const models = createRouteModels('live', {
      settings: live,
      transport: { kind: 'live', apiKey },
    });
    writers.live = models.writer;
    describers.live = models.describer;
  }
  if (scripted) {
    const answers = await new ScriptModuleClient().load(
      config.MODELS_SCRIPT_MODULE,
    );
    const models = createRouteModels('scripted', {
      settings: scripted,
      transport: { kind: 'scripted', ...answers },
    });
    writers.scripted = models.writer;
    describers.scripted = models.describer;
  }
  return { writers, describers };
}

const failTemporal = (error: unknown): never => {
  throw new CannotReachError('temporal', error);
};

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
    await retention.read().catch(failTemporal),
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
  const { writers, describers } = await createModels(config);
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
    suppliers: Object.values(writers).map((model) => model.charges),
    attemptEnded,
    logger,
  });
  const services = createStoryPlayWorkerServices(
    storyPlay,
    writers,
    describers,
  );
  return {
    dataConverter,
    ...createStoryPlayWorkload({ workflows, services }),
    checkReady: () => database.checkConnection(),
    close: () => resources.close(),
  };
}

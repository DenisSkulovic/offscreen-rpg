import {
  createRedisClient,
  createSubscriber,
  type RedisClient,
} from '@offscreen/cache';
import { createContentPackageServices } from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import {
  createObjectStorage,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { composeStoryPlayConfig, createStoryPlay } from '@offscreen/story-play';
import { offscreenDeploymentSchema } from '@offscreen/story-play/schemas';
import {
  createChangeHub,
  createInspection,
  createPreviewHub,
  receivePreviews,
  type PreviewHub,
} from '@offscreen/story-play/inspection';
import {
  startAttemptWith,
  startIllustrationWith,
} from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import {
  readInspectionConfig,
  readPreviewSubscriberUrl,
  readStoryConfig,
} from '../config/env.schema.js';
import { traceIntoExecutions } from './execution-trace.js';
import type { StoryRuntimeDependencies } from '../modules/story-play/story-play.providers.js';

const { starterReleases } = createContentPackageServices();

/**
 * The process connections of the story routes; empty without story settings. Redis carries
 * content-free hints and, for development inspection, preview text on its own user, so
 * startup does not wait for it.
 */
export async function createStoryRuntime(
  env: Record<string, string | undefined>,
  logger: Logger,
  /** The process's client, connected and closed by its owner; required with story settings. */
  redis: RedisClient | undefined,
  db: Db,
): Promise<StoryRuntimeDependencies> {
  // Parsed first: a refused inspection setting stops startup with or without story settings.
  const inspectionConfig = readInspectionConfig(env);
  const config = readStoryConfig(env);
  if (!config) {
    return {};
  }
  if (!redis) {
    throw new Error('story settings need the process Redis client');
  }
  const release = await starterReleases.read(config.starterContentDir);
  const { address, namespace, taskQueue, payloadKeys } = config.temporal;
  const objects = createObjectStorage(config.objectStorage);
  // The Worker's converter: it must be able to read what this Client starts.
  const dataConverter = createDataConverter({
    keyRing: payloadKeys,
    claimCheck: { storage: objects, namespace },
  });
  // Connected before Redis, so a failure here leaves nothing open.
  const connection = await Connection.connect({ address });
  const client = new Client({
    connection,
    namespace,
    dataConverter,
    interceptors: { workflow: [traceIntoExecutions] },
  });
  const { subscriber, connected } = openHintSubscribers(redis, logger);
  const deployment = offscreenDeploymentSchema
    .optional()
    .parse(env.OFFSCREEN_DEPLOYMENT);
  const start = startAttemptWith(client, taskQueue);
  const changes = createChangeHub();
  const previews = createPreviewHub();
  const storyPlayConfig = composeStoryPlayConfig({
    db,
    deployment: deployment === 'development-poc' ? 'development' : 'release',
    routes: config.writerRoutes,
    changes,
    illustrations: illustrationsOf(objects, client, taskQueue, logger),
    // A failed start is left to recovery (API-33); only this fixed text is logged.
    startAttempt: (attemptId) =>
      start(attemptId).catch(() => {
        logger.warn('story play attempt start failed; left to recovery');
      }),
    notify: hintOf(redis),
  });
  const storyPlay = createStoryPlay(storyPlayConfig);
  const inspection = createInspection({
    db,
    usage: storyPlayConfig.usage,
    deployment: deployment === 'development-poc' ? 'development' : 'release',
    allowlist: inspectionConfig.DEV_INSPECTORS ?? [],
    previews,
    changes,
  });
  // Worker notices reach this process's readers; without them readers recover by the recheck.
  const stopNotices = connected
    .then(() => storyPlay.receiveNotices(subscriber))
    .catch(() => {
      logger.warn('story notices unavailable');
      return undefined;
    });
  // The Worker's previews, on the dedicated user: only with inspection and its own setting.
  const stopPreviews = inspection
    ? openPreviews(env, logger, previews.receive)
    : Promise.resolve(undefined);
  let closed: Promise<void> | undefined;
  return {
    release,
    storyPlay,
    ...(inspection && {
      dev: { inspection, inspectors: inspectionConfig.DEV_INSPECTORS ?? [] },
    }),
    close: () =>
      (closed ??= (async () => {
        await (await stopNotices)?.().catch(() => undefined);
        await (await stopPreviews)?.().catch(() => undefined);
        subscriber.close();
        objects.destroy();
        await connection.close();
      })()),
  };
}

/** Content-free and best effort (SP-180). */
function hintOf(redis: RedisClient) {
  return (storyId: string) =>
    redis.publish(`story:${storyId}:hint`, '1').then(
      () => undefined,
      () => undefined,
    );
}

/** Live generation stays disabled: the composer offers only the development generator (SP-211). */
function illustrationsOf(
  storage: ObjectStorage,
  client: Client,
  taskQueue: string,
  logger: Logger,
) {
  const start = startIllustrationWith(client, taskQueue);
  return {
    storage,
    // A failed start is left to recovery (SP-221); only this fixed text is logged.
    startIllustration: (job: Parameters<typeof start>[0]) =>
      start(job).catch(() => {
        logger.warn('story play illustration start failed; left to recovery');
      }),
  };
}

/** The story hint subscriber, on its own connection; it connects in the background. */
function openHintSubscribers(redis: RedisClient, logger: Logger) {
  const report = (): undefined => {
    logger.warn('redis connection error');
  };
  const subscriber = createSubscriber(redis, report);
  const connected = subscriber.connect();
  connected.catch(report);
  return { subscriber, connected };
}

/** Receives the Worker's previews on their own connection; any failure leaves the API running. */
async function openPreviews(
  env: Record<string, string | undefined>,
  logger: Logger,
  receive: PreviewHub['receive'],
): Promise<(() => Promise<void>) | undefined> {
  const url = readPreviewSubscriberUrl(env);
  if (url === undefined) {
    return undefined;
  }
  const report = (): undefined => {
    logger.warn('preview connection error');
  };
  const client = createRedisClient(url, report);
  try {
    const subscriber = createSubscriber(client, report);
    await subscriber.connect();
    const stop = await receivePreviews(subscriber, receive);
    return async () => {
      await stop();
      subscriber.close();
      client.destroy();
    };
  } catch {
    report();
    client.destroy();
    return undefined;
  }
}

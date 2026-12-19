import {
  createRedisClient,
  createSubscriber,
  type RedisClient,
} from '@offscreen/cache';
import { readStarterRelease } from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import { createObjectStorage } from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { offscreenDeploymentSchema } from '@offscreen/story-play';
import {
  composeStoryPlayConfig,
  createStoryPlay,
} from '@offscreen/story-play/renewal';
import { startAttemptWith } from '@offscreen/story-play/worker';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import {
  readInspectionConfig,
  readPreviewSubscriberUrl,
  readStoryConfig,
} from '../config/env.schema.js';
import { traceIntoExecutions } from './execution-trace.js';
import type { StoryRuntimeDependencies } from '../modules/story-play/story-play.providers.js';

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
  const inspection = readInspectionConfig(env);
  const previewUrl = readPreviewSubscriberUrl(env);
  const config = readStoryConfig(env);
  if (!config) {
    return {};
  }
  if (!redis) {
    throw new Error('story settings need the process Redis client');
  }
  const release = await readStarterRelease(config.starterContentDir);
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
  const { subscriber, connected, previewSubscriber } = openHintSubscribers(
    redis,
    previewUrl,
    logger,
  );
  const deployment = offscreenDeploymentSchema
    .optional()
    .parse(env.OFFSCREEN_DEPLOYMENT);
  const start = startAttemptWith(client, taskQueue);
  const storyPlay = createStoryPlay(
    composeStoryPlayConfig({
      db,
      release,
      deployment: deployment === 'development-poc' ? 'development' : 'release',
      routes: config.writerRoutes,
      // A failed start is left to recovery (API-33); only this fixed text is logged.
      startAttempt: (attemptId) =>
        start(attemptId).catch(() => {
          logger.warn('story play attempt start failed; left to recovery');
        }),
      // Content-free and best effort (SP-180).
      notify: (storyId) =>
        redis.publish(`story:${storyId}:hint`, '1').then(
          () => undefined,
          () => undefined,
        ),
    }),
  );
  // Worker notices reach this process's readers; without them readers recover by the recheck.
  const stopNotices = connected
    .then(() => storyPlay.receiveNotices(subscriber))
    .catch(() => {
      logger.warn('story notices unavailable');
      return undefined;
    });
  let closed: Promise<void> | undefined;
  return {
    release,
    storyPlay,
    subscriber,
    previewSubscriber,
    inspection,
    close: () =>
      (closed ??= (async () => {
        await (await stopNotices)?.().catch(() => undefined);
        subscriber.close();
        previewSubscriber?.close();
        objects.destroy();
        await connection.close();
      })()),
  };
}

/**
 * The story hint subscribers, each on its own connection: one under the process's Redis user, and
 * in development inspection one under the preview user. They connect in the background.
 */
function openHintSubscribers(
  redis: RedisClient,
  previewUrl: string | undefined,
  logger: Logger,
) {
  const report = (): undefined => {
    logger.warn('redis connection error');
  };
  const subscriber = createSubscriber(redis, report);
  const connected = subscriber.connect();
  connected.catch(report);
  // `createSubscriber` duplicates the preview client; the original is never connected.
  const previewSubscriber =
    previewUrl === undefined
      ? undefined
      : createSubscriber(createRedisClient(previewUrl, report), report);
  if (previewSubscriber !== undefined) {
    void previewSubscriber.connect().catch(report);
  }
  return { subscriber, connected, previewSubscriber };
}

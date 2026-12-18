import {
  createRedisClient,
  createSubscriber,
  type RedisClient,
} from '@offscreen/cache';
import { readStarterRelease } from '@offscreen/content-packages';
import { createObjectStorage } from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { traceIntoExecutions } from './execution-trace.js';
import {
  composeStoryPlayAuthorities,
  storyPlayRuntime,
  writerAdmissionPolicy,
} from '@offscreen/story-play/execution';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import { offscreenDeploymentSchema } from '@offscreen/story-play';
import { createHintPublisher } from '@offscreen/story-play/progress';
import { createDataConverter } from '@offscreen/temporal-payloads';
import { Client, Connection } from '@temporalio/client';
import {
  readInspectionConfig,
  readPreviewSubscriberUrl,
  readStoryConfig,
} from '../config/env.schema.js';
import type { StoryRuntimeDependencies } from '../modules/story-play/story-play.providers.js';

/**
 * The process connections of the story routes; empty without story settings. Redis carries
 * content-free hints and, for development inspection, preview text on its own user, so
 * startup does not wait for it. Without funded authority composition, the package refuses
 * every funded admission.
 */
export async function createStoryRuntime(
  env: Record<string, string | undefined>,
  logger: Logger,
  /** The process's client, connected and closed by its owner; required with story settings. */
  redis: RedisClient | undefined,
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
  const policies: Partial<
    Record<ExecutionMode, ReturnType<typeof writerAdmissionPolicy>>
  > = {};
  if (config.writerRoutes.live) {
    policies.live = writerAdmissionPolicy(config.writerRoutes.live);
  }
  if (config.writerRoutes.scripted) {
    policies.scripted = writerAdmissionPolicy(config.writerRoutes.scripted);
  }
  const authority = composeStoryPlayAuthorities(policies);
  const storyRuntime = storyPlayRuntime({
    deployment: offscreenDeploymentSchema
      .optional()
      .parse(env.OFFSCREEN_DEPLOYMENT),
    scriptedRuntimeConfigured: authority.scripted !== undefined,
  });
  // The Worker's converter: it must be able to read what this Client starts.
  const objects = createObjectStorage(config.objectStorage);
  const dataConverter = createDataConverter({
    keyRing: payloadKeys,
    claimCheck: {
      storage: objects,
      namespace,
    },
  });
  // Connected before Redis, so a failure here leaves nothing open.
  const connection = await Connection.connect({ address });
  const client = new Client({
    connection,
    namespace,
    dataConverter,
    interceptors: { workflow: [traceIntoExecutions] },
  });
  const { subscriber, previewSubscriber } = openHintSubscribers(
    redis,
    previewUrl,
    logger,
  );
  const publisher = createHintPublisher(redis);
  let closed: Promise<void> | undefined;
  return {
    keys: config.quoteKeys,
    quoteTtlSeconds: config.quoteTtlSeconds,
    release,
    subscriber,
    previewSubscriber,
    hints: { storyChanged: (storyId) => publisher.publish(storyId) },
    writer: { authority, storyRuntime },
    inspection,
    execution: { client, taskQueue },
    close: () =>
      (closed ??= (async () => {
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
  void subscriber.connect().catch(report);
  // `createSubscriber` duplicates the preview client; the original is never connected.
  const previewSubscriber =
    previewUrl === undefined
      ? undefined
      : createSubscriber(createRedisClient(previewUrl, report), report);
  if (previewSubscriber !== undefined) {
    void previewSubscriber.connect().catch(report);
  }
  return { subscriber, previewSubscriber };
}

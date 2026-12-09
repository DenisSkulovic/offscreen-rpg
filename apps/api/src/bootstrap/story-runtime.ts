import { S3Client } from '@aws-sdk/client-s3';
import { createRedisClient, createSubscriber } from '@offscreen/cache';
import { readStarterRelease } from '@offscreen/content-packages';
import { S3ObjectStorage } from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import {
  composeStoryPlayAuthorities,
  runtimeFromAuthority,
  writerAdmissionPolicy,
} from '@offscreen/story-play/execution';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
import { createHintPublisher } from '@offscreen/story-play/progress';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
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
): Promise<StoryRuntimeDependencies> {
  // Parsed first: a refused inspection setting stops startup with or without story settings.
  const inspection = readInspectionConfig(env);
  const previewUrl = readPreviewSubscriberUrl(env);
  const config = readStoryConfig(env);
  if (!config) {
    if (env.STORY_LIVE_AUTHORIZATION?.trim() || env.STORY_SYNTHETIC_FUNDING) {
      throw new Error('Story funding requires story settings');
    }
    return {};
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
  let authority;
  try {
    authority = composeStoryPlayAuthorities(env, policies);
  } catch (error) {
    throw new Error((error as Error).message);
  }
  const runtime = runtimeFromAuthority(authority, {
    deployment: env.OFFSCREEN_DEPLOYMENT as
      | 'development-poc'
      | 'staging'
      | 'production'
      | undefined,
    scriptedRuntimeConfigured: authority.scripted !== undefined,
  });
  const defaultPolicy =
    policies.live ?? policies.scripted ?? writerAdmissionPolicy(
      config.writerRoutes.scripted ?? config.writerRoutes.live!,
    );
  const defaultDeps =
    (policies.live && authority.live) ??
    (policies.scripted && authority.scripted)!;
  // Missing funding composition blocks funded admission, not API startup (LIVE-BOOT-01).
  // The Worker's converter: it must be able to read what this Client starts.
  const { bucket, region, endpoint, prefix, forcePathStyle } =
    config.objectStorage;
  const s3 = new S3Client({
    region,
    forcePathStyle,
    ...(endpoint !== undefined && { endpoint }),
  });
  const dataConverter = createDataConverter({
    keyRing: new KeyRing(payloadKeys),
    claimCheck: {
      storage: new S3ObjectStorage({
        client: s3,
        bucket,
        ...(prefix !== undefined && { prefix }),
      }),
      namespace,
    },
  });
  // Connected before Redis, so a failure here leaves nothing open.
  const connection = await Connection.connect({ address });
  const client = new Client({ connection, namespace, dataConverter });
  const report = () => void logger.warn('redis connection error') as undefined;
  const redis = createRedisClient(config.redisUrl, report);
  const subscriber = createSubscriber(redis, report);
  void redis.connect().catch(report);
  void subscriber.connect().catch(report);
  const previewRedis =
    previewUrl === undefined
      ? undefined
      : createRedisClient(previewUrl, report);
  // `createSubscriber` duplicates it; the original is never connected.
  const previewSubscriber =
    previewRedis && createSubscriber(previewRedis, report);
  if (previewSubscriber !== undefined) {
    void previewSubscriber.connect().catch(report);
  }
  const publisher = createHintPublisher(redis);
  let closed: Promise<void> | undefined;
  return {
    keys: config.quoteKeys,
    quoteTtlSeconds: config.quoteTtlSeconds,
    release,
    subscriber,
    previewSubscriber,
    hints: { storyChanged: (storyId) => publisher.publish(storyId) },
    writer: {
      policy: defaultPolicy,
      funding: defaultDeps.funding,
      liveAuthority: defaultDeps.liveAuthority,
      authority,
      storyRuntime: runtime,
    },
    inspection,
    execution: { client, taskQueue },
    close: () =>
      (closed ??= (async () => {
        subscriber.close();
        previewSubscriber?.close();
        redis.destroy();
        s3.destroy();
        await connection.close();
      })()),
  };
}
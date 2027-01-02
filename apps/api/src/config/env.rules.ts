import { findBillingConfig } from '@offscreen/billing';
import type { BillingConfig } from '@offscreen/billing';
import { findRedisConfig } from '@offscreen/cache';
import { readObjectStorageConfig } from '@offscreen/object-storage';
import { inspectionConfigSchema } from '@offscreen/story-play/schemas';
import {
  hasStorySettings,
  parseEnv,
  refuseRetiredEnvVars,
  requireStoryRedis,
} from './env-check.rules.js';
import {
  apiEnvSchema,
  brokerSchema,
  storyDeploymentSchema,
  storyEnvSchema,
} from './env.schema.js';

/**
 * Settings of the story routes: all absent (`undefined`, the routes that need them answer
 * unavailable) or all valid. A partial set is a startup error.
 */
export function readStoryConfig(env: Record<string, string | undefined>) {
  if (!hasStorySettings(env)) {
    return undefined;
  }
  const data = parseEnv(storyEnvSchema, env);
  parseEnv(storyDeploymentSchema, env);
  requireStoryRedis(env);
  let objectStorage;
  try {
    objectStorage = readObjectStorageConfig(env);
  } catch (error) {
    throw new Error(
      `Invalid API configuration: ${error instanceof Error ? error.message : String(error)}`,
      {
        cause: error,
      },
    );
  }
  return {
    starterContentDir: data.STARTER_CONTENT_DIR,
    temporal: {
      address: data.TEMPORAL_ADDRESS,
      namespace: data.TEMPORAL_NAMESPACE,
      taskQueue: data.TEMPORAL_TASK_QUEUE,
      payloadKeys: data.PAYLOAD_CODEC_KEYS,
    },
    writerRoutes: data.WRITER_ROUTES,
    cacheBuiltinStorytellers: data.STORYTELLER_REVISION_CACHE === 'on',
    streamsPerProcess: data.API_STORY_STREAMS_PER_PROCESS,
    objectStorage,
  };
}

/** Development inspection. A set `DEV_INSPECTORS` outside `development-poc` refuses to boot. */
export function readInspectionConfig(env: Record<string, string | undefined>) {
  // Not `parseEnv`: the package's schema is typed by its own Zod copy.
  const parsed = inspectionConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid API configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return parsed.data;
}

const redisUser = (url: string | undefined) =>
  url && URL.canParse(url) ? decodeURIComponent(new URL(url).username) : '';

/**
 * The dedicated Redis user that may read preview text. Unset means no preview. It is refused
 * outside `development-poc` and when it is the ordinary Redis user.
 */
export function readPreviewSubscriberUrl(
  env: Record<string, string | undefined>,
): string | undefined {
  const raw = env.PREVIEW_SUBSCRIBER_REDIS_URL;
  if (raw === undefined) {
    return undefined;
  }
  const refuse = (): never => {
    throw new Error('Invalid API configuration: PREVIEW_SUBSCRIBER_REDIS_URL');
  };
  if (env.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
    return refuse();
  }
  let url: string;
  try {
    const config = findRedisConfig({ REDIS_URL: raw });
    if (config === undefined) {
      return refuse();
    }
    url = config.url;
  } catch {
    return refuse();
  }
  return redisUser(url) === redisUser(env.REDIS_URL) ? refuse() : url;
}

export function readConfig(env: Record<string, string | undefined>) {
  refuseRetiredEnvVars(env);
  const data = parseEnv(apiEnvSchema, env);
  return {
    host: data.API_HOST,
    port: data.API_PORT,
    trustedProxyHops: data.API_TRUSTED_PROXY_HOPS,
    /** The process's one Redis: shared rate-limit counts and the story hints. Unset runs without. */
    redisUrl: findRedisConfig(env)?.url,
    /** The Stripe test-mode settings and the broker's address; undefined when billing is not configured (API-75). */
    billing: findBilling(env),
  };
}

function findBilling(
  env: Record<string, string | undefined>,
): (BillingConfig & { brokerUrl: string }) | undefined {
  const billing = findStripeSettings(env);
  return (
    billing && {
      ...billing,
      brokerUrl: parseEnv(brokerSchema, env).RABBITMQ_URL,
    }
  );
}

function findStripeSettings(
  env: Record<string, string | undefined>,
): BillingConfig | undefined {
  try {
    return findBillingConfig(env);
  } catch (error) {
    throw new Error(
      `Invalid API configuration: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

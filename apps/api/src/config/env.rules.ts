import { findBillingConfig } from '@offscreen/billing';
import type { BillingConfig } from '@offscreen/billing';
import { findRedisConfig } from '@offscreen/cache';
import { readObjectStorageConfig } from '@offscreen/object-storage';
import { inspectionConfigSchema } from '@offscreen/story-play/schemas';
import type { z } from 'zod';
import { apiEnvSchema, storyEnvSchema } from './env.schema.js';

const RETIRED_ENV_VARS = [
  'OFFSCREEN_DOCUMENT_STORE',
  'OFFSCREEN_DOCUMENT_ROOT',
  'OFFSCREEN_DEFAULT_RULE_ROOT_HASH',
  'OFFSCREEN_DEFAULT_RULE_SOURCE',
] as const;

export function refuseRetiredEnvVars(
  env: Record<string, string | undefined>,
): void {
  const present = RETIRED_ENV_VARS.filter((name) => env[name]?.trim());
  if (present.length > 0) {
    throw new Error(
      `Invalid API configuration: ${present.join(', ')}: retired`,
    );
  }
}

/** Field names only: the configuration holds credentials. */
export function parseEnv<T extends z.ZodType>(
  shape: T,
  env: Record<string, string | undefined>,
): z.output<T> {
  const parsed = shape.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `Invalid API configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return parsed.data;
}

/** Whether any setting of the story routes is present: then all of them are needed. */
export function hasStorySettings(
  env: Record<string, string | undefined>,
): boolean {
  return Object.keys(storyEnvSchema.shape).some((name) => env[name]?.trim());
}

/** The story routes publish and subscribe to hints on the process's Redis (`readConfig`). */
export function requireStoryRedis(
  env: Record<string, string | undefined>,
): void {
  if (findRedisConfig(env) === undefined) {
    throw new Error('Invalid API configuration: REDIS_URL');
  }
}

/**
 * Settings of the story routes: all absent (`undefined`, the routes that need them answer
 * unavailable) or all valid. A partial set is a startup error.
 */
export function readStoryConfig(env: Record<string, string | undefined>) {
  if (!hasStorySettings(env)) {
    return undefined;
  }
  const data = parseEnv(storyEnvSchema, env);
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
    /** The Stripe test-mode settings; undefined when billing is not configured (API-75). */
    billing: findBilling(env),
  };
}

function findBilling(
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

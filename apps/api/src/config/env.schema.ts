import { readRedisConfig } from '@offscreen/cache';
import { readObjectStorageConfig } from '@offscreen/object-storage';
import { offscreenDeploymentSchema } from '@offscreen/story-play';
import { writerRoutesConfigurationSchema } from '@offscreen/story-play/execution';
import { inspectionConfigSchema } from '@offscreen/story-play/inspection';
import { readKeyRing } from '@offscreen/temporal-payloads';
import { z } from 'zod';

const RETIRED_ENV_VARS = [
  'OFFSCREEN_DOCUMENT_STORE',
  'OFFSCREEN_DOCUMENT_ROOT',
  'OFFSCREEN_DEFAULT_RULE_ROOT_HASH',
  'OFFSCREEN_DEFAULT_RULE_SOURCE',
] as const;

function refuseRetiredEnvVars(env: Record<string, string | undefined>): void {
  for (const key of RETIRED_ENV_VARS) {
    if (env[key]?.trim()) {
      throw new Error(`${key} is retired`);
    }
  }
}

const schema = z.object({
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535))
    .prefault('3001'),
  // Proxies in front of the API: the Gateway in release (1), none in local development.
  API_TRUSTED_PROXY_HOPS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(4))
    .prefault('0'),
});

// Matches the quote signer's ring: kid is a segment of the token, keys are raw bytes
// of at least 32, written here as unpadded base64url.
const quoteKeySchema = z.strictObject({
  kid: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  key: z
    .base64url()
    .transform((text) => Buffer.from(text, 'base64url'))
    .refine((key) => key.length >= 32),
});

const quoteKeyRingSchema = z
  .strictObject({
    current: quoteKeySchema,
    previous: z.array(quoteKeySchema.extend({ retiredAt: z.iso.datetime() })),
  })
  .refine(({ current, previous }) => {
    const kids = [current, ...previous].map((entry) => entry.kid);
    return new Set(kids).size === kids.length;
  });

const json = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // The parse error quotes its input, which can be key material.
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

// WRITER_ROUTES is parsed exactly as the Worker host parses it, and PAYLOAD_CODEC_KEYS and
// OBJECT_STORAGE_* by their owners: both processes must agree on the payload converter and the routes.
const payloadKeyRing = z.string().transform((value, context) => {
  try {
    return readKeyRing({ PAYLOAD_CODEC_KEYS: value });
  } catch {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

const storySchema = z
  .object({
    STORY_QUOTE_TTL: z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.number().int().min(1).max(600))
      .prefault('600'),
    STORY_QUOTE_KEYS: json.pipe(quoteKeyRingSchema),
    STARTER_CONTENT_DIR: z.string().min(1),
    TEMPORAL_ADDRESS: z.string().min(1),
    TEMPORAL_NAMESPACE: z.string().min(1),
    TEMPORAL_TASK_QUEUE: z.string().min(1),
    PAYLOAD_CODEC_KEYS: payloadKeyRing,
    WRITER_ROUTES: json.pipe(
      writerRoutesConfigurationSchema.superRefine((routes, context) => {
        for (const route of [routes.live, routes.scripted]) {
          if (route && !route.endpoint.endsWith('/chat/completions')) {
            context.addIssue({ code: 'custom', path: ['WRITER_ROUTES'] });
          }
        }
      }),
    ),
    // Listed so that they count towards a partial set; readObjectStorageConfig parses them.
    OBJECT_STORAGE_BUCKET: z.string().optional(),
    OBJECT_STORAGE_REGION: z.string().optional(),
    OBJECT_STORAGE_ENDPOINT: z.string().optional(),
    OBJECT_STORAGE_PREFIX: z.string().optional(),
    OBJECT_STORAGE_FORCE_PATH_STYLE: z.string().optional(),
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema.optional(),
  })
  .superRefine((env, context) => {
    if (
      env.WRITER_ROUTES.scripted !== undefined &&
      env.OFFSCREEN_DEPLOYMENT !== undefined &&
      env.OFFSCREEN_DEPLOYMENT !== 'development-poc'
    ) {
      context.addIssue({ code: 'custom', path: ['WRITER_ROUTES'] });
      context.addIssue({ code: 'custom', path: ['OFFSCREEN_DEPLOYMENT'] });
    }
  });

// The unfiltered archive exists only in the one named development deployment.
const archiveSchema = z
  .object({
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema,
    OFFSCREEN_STORY_ARCHIVE: z.enum(['unfiltered-poc']).optional(),
  })
  .superRefine((env, context) => {
    if (
      env.OFFSCREEN_STORY_ARCHIVE !== undefined &&
      env.OFFSCREEN_DEPLOYMENT !== 'development-poc'
    ) {
      context.addIssue({ code: 'custom', path: ['OFFSCREEN_DEPLOYMENT'] });
    }
  });

/** Field names only: the configuration holds credentials. */
function parseEnv<T extends z.ZodType>(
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

/**
 * Settings of the story routes: all absent (`undefined`, the routes that need them answer
 * unavailable) or all valid. A partial set is a startup error.
 */
export function readStoryConfig(env: Record<string, string | undefined>) {
  if (Object.keys(storySchema.shape).every((name) => !env[name]?.trim())) {
    return undefined;
  }
  const data = parseEnv(storySchema, env);
  // The story routes publish and subscribe to hints on the process's Redis (`readConfig`).
  if (readRedisConfig(env) === undefined) {
    throw new Error('Invalid API configuration: REDIS_URL');
  }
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
    quoteTtlSeconds: data.STORY_QUOTE_TTL,
    quoteKeys: data.STORY_QUOTE_KEYS,
    starterContentDir: data.STARTER_CONTENT_DIR,
    temporal: {
      address: data.TEMPORAL_ADDRESS,
      namespace: data.TEMPORAL_NAMESPACE,
      taskQueue: data.TEMPORAL_TASK_QUEUE,
      payloadKeys: data.PAYLOAD_CODEC_KEYS,
    },
    writerRoutes: data.WRITER_ROUTES,
    objectStorage,
  };
}

/** Whether the archive routes are registered. Unset means off. */
export function readStoryArchiveEnabled(
  env: Record<string, string | undefined>,
): boolean {
  return (
    parseEnv(archiveSchema, env).OFFSCREEN_STORY_ARCHIVE === 'unfiltered-poc'
  );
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
    const config = readRedisConfig({ REDIS_URL: raw });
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
  const data = parseEnv(schema, env);
  return {
    host: data.API_HOST,
    port: data.API_PORT,
    trustedProxyHops: data.API_TRUSTED_PROXY_HOPS,
    /** The process's one Redis: shared rate-limit counts and the story hints. Unset runs without. */
    redisUrl: readRedisConfig(env)?.url,
  };
}

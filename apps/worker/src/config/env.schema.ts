import { readRedisConfig } from '@offscreen/cache';
import { offscreenDeploymentSchema } from '@offscreen/story-play';
import {
  composeStoryPlayAuthority,
  writerAdmissionPolicy,
  writerRouteConfigurationSchema,
  WRITER_EXECUTION,
} from '@offscreen/story-play/execution';
import { inspectionConfigSchema } from '@offscreen/story-play/inspection';
import { z } from 'zod';

const integer = (fallback: number, minimum: number, maximum: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(minimum).max(maximum))
    .prefault(String(fallback));

const text = z.string().min(1);

const json = z.string().transform((value, context): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    // The parse error quotes its input, which can be key material.
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

const redisUrl = z.string().transform((value, context) => {
  try {
    return readRedisConfig({ REDIS_URL: value })!.url;
  } catch {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

// 32 raw bytes written as unpadded base64url.
const payloadKey = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
  key: z
    .base64url()
    .transform((value) => Buffer.from(value, 'base64url'))
    .refine((key) => key.length === 32),
});

const payloadKeys = z
  .strictObject({
    current: payloadKey,
    previous: z.array(payloadKey).default([]),
  })
  .refine(({ current, previous }) => {
    const ids = [current, ...previous].map((entry) => entry.id);
    return new Set(ids).size === ids.length;
  });

const SEND_PATH = '/chat/completions';

const schema = z
  .object({
    WORKER_ROLE: z.enum(['story-play']),
    OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema,
    DEV_INSPECTORS: inspectionConfigSchema.shape.DEV_INSPECTORS,
    // Set by the development launcher. Unset or invalid, the Worker runs without tracing.
    AGENT_TRACING_ENDPOINT: z.string().optional(),
    AGENT_TRACING_API_KEY: z.string().optional(),
    // Unset, no story hints are published and streams rely on their own reads.
    REDIS_URL: redisUrl.optional(),
    // Unset, no preview exists. Set it only once the dedicated ACL user's isolation is proven.
    PREVIEW_REDIS_URL: redisUrl.optional(),
    TEMPORAL_ADDRESS: text,
    TEMPORAL_NAMESPACE: text,
    TEMPORAL_TASK_QUEUE: text,
    WORKER_DEPLOYMENT_NAME: text,
    WORKER_BUILD_ID: text,
    WORKFLOW_BUNDLE_PATH: text.optional(),
    OBJECT_STORAGE_BUCKET: text,
    OBJECT_STORAGE_REGION: text,
    OBJECT_STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    OBJECT_STORAGE_PREFIX: text.optional(),
    OBJECT_STORAGE_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false'),
    PAYLOAD_CODEC_KEYS: json.pipe(payloadKeys),
    // The writer route and its prices. There is no default route.
    WRITER_ROUTE: json.pipe(
      writerRouteConfigurationSchema.refine(({ endpoint }) =>
        endpoint.endsWith(SEND_PATH),
      ),
    ),
    // There is no default transport: sending to a provider is always chosen.
    MODELS_TRANSPORT: z.enum(['live', 'scripted']),
    MODELS_API_KEY: text.optional(),
    MODELS_SCRIPT_MODULE: text.optional(),
    WORKER_ACTIVITY_SLOTS: integer(20, 1, 500),
    // The Temporal SDK needs at least two Workflow task slots with its cache on.
    WORKER_WORKFLOW_SLOTS: integer(40, 2, 500),
    WORKER_SHUTDOWN_GRACE_MS: integer(
      WRITER_EXECUTION.stepDeadlineMs + 60_000,
      WRITER_EXECUTION.stepDeadlineMs + 1,
      3_600_000,
    ),
    HEALTH_HOST: text.default('127.0.0.1'),
    HEALTH_PORT: integer(8081, 0, 65535),
    STORY_LIVE_AUTHORIZATION: z.string().min(2).optional(),
    STORY_SYNTHETIC_FUNDING: z.enum(['enabled']).optional(),
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: z.string().optional(),
  })
  .superRefine((env, context) => {
    const refuse = (name: string) => {
      context.addIssue({ code: 'custom', path: [name] });
    };
    if (env.MODELS_TRANSPORT === 'scripted') {
      // An unset deployment enables nothing.
      if (env.OFFSCREEN_DEPLOYMENT !== 'development-poc') {
        refuse('MODELS_TRANSPORT');
      }
      if (env.MODELS_SCRIPT_MODULE === undefined) {
        refuse('MODELS_SCRIPT_MODULE');
      }
    } else {
      if (env.MODELS_API_KEY === undefined) {
        refuse('MODELS_API_KEY');
      }
      if (env.MODELS_SCRIPT_MODULE !== undefined) {
        refuse('MODELS_SCRIPT_MODULE');
      }
    }
    const development = env.OFFSCREEN_DEPLOYMENT === 'development-poc';
    if (env.DEV_INSPECTORS !== undefined && !development) {
      refuse('DEV_INSPECTORS');
    }
    // Private text never travels on the cache's credentials.
    if (
      env.PREVIEW_REDIS_URL !== undefined &&
      (!development ||
        (env.REDIS_URL !== undefined &&
          new URL(env.REDIS_URL).username ===
            new URL(env.PREVIEW_REDIS_URL).username))
    ) {
      refuse('PREVIEW_REDIS_URL');
    }
    const deployed =
      env.OFFSCREEN_DEPLOYMENT === 'production' ||
      env.OFFSCREEN_DEPLOYMENT === 'staging';
    if (deployed && env.WORKFLOW_BUNDLE_PATH === undefined) {
      refuse('WORKFLOW_BUNDLE_PATH');
    }
    if (env.WRITER_ROUTE.transport !== env.MODELS_TRANSPORT) {
      refuse('MODELS_TRANSPORT');
      refuse('WRITER_ROUTE');
    }
    if (
      env.STORY_LIVE_AUTHORIZATION !== undefined &&
      env.STORY_SYNTHETIC_FUNDING !== undefined
    ) {
      refuse('STORY_LIVE_AUTHORIZATION');
      refuse('STORY_SYNTHETIC_FUNDING');
    }
  });

/** Throws with variable names only: the configuration holds credentials. */
export function readWorkerConfig(env: Record<string, string | undefined>) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const names = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new ConfigurationError(
      `Invalid Worker configuration: ${[...names].join(', ')}`,
    );
  }
  const data = parsed.data;
  const policy = writerAdmissionPolicy(data.WRITER_ROUTE);
  let funding;
  let liveAuthority;
  try {
    ({ funding, liveAuthority } = composeStoryPlayAuthority(env, policy));
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: ${(error as Error).message}`,
    );
  }
  return {
    ...data,
    funding,
    liveAuthority,
    providerBaseUrl: data.WRITER_ROUTE.endpoint.slice(0, -SEND_PATH.length),
  };
}

export type WorkerConfig = ReturnType<typeof readWorkerConfig>;

/** A refusal to start whose message is safe to print. */
export class ConfigurationError extends Error {}

import { readRedisConfig } from '@offscreen/cache';
import { offscreenDeploymentSchema } from '@offscreen/story-play';
import {
  composeStoryPlayAuthorities,
  writerAdmissionPolicy,
  writerRoutesConfigurationSchema,
  WRITER_EXECUTION,
  type StoryPlayAuthorityByTransport,
  type StoryPlayAuthorityDeps,
  type WriterAdmissionPolicy,
  type WriterRoutesConfiguration,
} from '@offscreen/story-play/execution';
import type { ExecutionMode } from '@offscreen/story-play/schemas';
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
    WRITER_ROUTES: json.pipe(
      writerRoutesConfigurationSchema.superRefine((routes, context) => {
        for (const route of [routes.live, routes.scripted]) {
          if (route && !route.endpoint.endsWith(SEND_PATH)) {
            context.addIssue({ code: 'custom', path: ['WRITER_ROUTES'] });
          }
        }
      }),
    ),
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
    const refuse = (name: string) =>
      context.addIssue({ code: 'custom', path: [name] });
    const development = env.OFFSCREEN_DEPLOYMENT === 'development-poc';
    if (env.WRITER_ROUTES.scripted !== undefined) {
      if (!development) {
        refuse('WRITER_ROUTES');
        refuse('OFFSCREEN_DEPLOYMENT');
      }
      if (env.MODELS_SCRIPT_MODULE === undefined) {
        refuse('MODELS_SCRIPT_MODULE');
      }
    }
    if (env.WRITER_ROUTES.live !== undefined && env.MODELS_API_KEY === undefined) {
      refuse('MODELS_API_KEY');
    }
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
    if (
      env.STORY_LIVE_AUTHORIZATION !== undefined &&
      env.STORY_SYNTHETIC_FUNDING !== undefined
    ) {
      refuse('STORY_LIVE_AUTHORIZATION');
      refuse('STORY_SYNTHETIC_FUNDING');
    }
    if (
      env.STORY_LIVE_AUTHORIZATION !== undefined &&
      env.WRITER_ROUTES.live === undefined
    ) {
      refuse('STORY_LIVE_AUTHORIZATION');
      refuse('WRITER_ROUTES');
    }
  });

/** Throws with variable names only: the configuration holds credentials. */
export function readWorkerConfig(
  env: Record<string, string | undefined>,
): WorkerConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const names = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new ConfigurationError(
      `Invalid Worker configuration: ${[...names].join(', ')}`,
    );
  }
  const data = parsed.data;
  const policies: Partial<
    Record<ExecutionMode, ReturnType<typeof writerAdmissionPolicy>>
  > = {};
  if (data.WRITER_ROUTES.live) {
    policies.live = writerAdmissionPolicy(data.WRITER_ROUTES.live);
  }
  if (data.WRITER_ROUTES.scripted) {
    policies.scripted = writerAdmissionPolicy(data.WRITER_ROUTES.scripted);
  }
  let authority;
  try {
    authority = composeStoryPlayAuthorities(env, policies);
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: ${(error as Error).message}`,
    );
  }
  const defaultDeps =
    (policies.live && authority.live) ??
    (policies.scripted && authority.scripted)!;
  const providerBaseUrl = data.WRITER_ROUTES.live
    ? data.WRITER_ROUTES.live.endpoint.slice(0, -SEND_PATH.length)
    : undefined;
  return {
    ...data,
    writerRoutes: data.WRITER_ROUTES,
    policies,
    authority,
    funding: defaultDeps.funding,
    liveAuthority: defaultDeps.liveAuthority,
    policy: defaultDeps.policy,
    providerBaseUrl,
  };
}

export interface WorkerConfig extends z.output<typeof schema> {
  readonly writerRoutes: WriterRoutesConfiguration;
  readonly policies: Partial<Record<ExecutionMode, WriterAdmissionPolicy>>;
  readonly authority: StoryPlayAuthorityByTransport;
  readonly funding: StoryPlayAuthorityDeps['funding'];
  readonly liveAuthority: StoryPlayAuthorityDeps['liveAuthority'];
  readonly policy: WriterAdmissionPolicy;
  readonly providerBaseUrl: string | undefined;
}

/** A refusal to start whose message is safe to print. */
export class ConfigurationError extends Error {}
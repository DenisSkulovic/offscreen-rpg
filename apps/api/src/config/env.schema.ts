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

const storySchema = z.object({
  STORY_QUOTE_TTL: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(600))
    .prefault('600'),
  STORY_QUOTE_KEYS: z
    .string()
    .transform((text, context): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        // The parse error quotes its input, which is key material.
        context.addIssue({ code: 'custom' });
        return z.NEVER;
      }
    })
    .pipe(quoteKeyRingSchema),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  STARTER_CONTENT_DIR: z.string().min(1),
  TEMPORAL_ADDRESS: z.string().min(1),
  TEMPORAL_NAMESPACE: z.string().min(1),
  TEMPORAL_TASK_QUEUE: z.string().min(1),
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
 * Settings of the story routes. Separate from `readConfig` so they become required only
 * where the story modules are composed.
 */
export function readStoryConfig(env: Record<string, string | undefined>) {
  const data = parseEnv(storySchema, env);
  return {
    quoteTtlSeconds: data.STORY_QUOTE_TTL,
    quoteKeys: data.STORY_QUOTE_KEYS,
    redisUrl: data.REDIS_URL,
    starterContentDir: data.STARTER_CONTENT_DIR,
    temporal: {
      address: data.TEMPORAL_ADDRESS,
      namespace: data.TEMPORAL_NAMESPACE,
      taskQueue: data.TEMPORAL_TASK_QUEUE,
    },
  };
}

export function readConfig(env: Record<string, string | undefined>) {
  refuseRetiredEnvVars(env);
  const data = parseEnv(schema, env);
  return { host: data.API_HOST, port: data.API_PORT };
}

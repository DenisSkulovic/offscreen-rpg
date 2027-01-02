import {
  offscreenDeploymentSchema,
  writerRoutesSchema,
} from '@offscreen/story-play/schemas';
import { readKeyRing } from '@offscreen/temporal-payloads';
import { z } from 'zod';

/** The settings of every process. */
export const apiEnvSchema = z.object({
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

// The address names the virtual host and the user; it holds a password, so no error repeats it.
const brokerUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, username, password, pathname } = new URL(value);
  return (
    ['amqp:', 'amqps:'].includes(protocol) &&
    username !== '' &&
    password !== '' &&
    pathname.length > 1
  );
});

/** What the billing settings need beside Billing's own (API-134). */
export const brokerSchema = z.object({ RABBITMQ_URL: brokerUrl });

/** The settings of the story routes, each by itself. */
export const storyEnvSchema = z.object({
  STARTER_CONTENT_DIR: z.string().min(1),
  TEMPORAL_ADDRESS: z.string().min(1),
  TEMPORAL_NAMESPACE: z.string().min(1),
  TEMPORAL_TASK_QUEUE: z.string().min(1),
  PAYLOAD_CODEC_KEYS: payloadKeyRing,
  WRITER_ROUTES: json.pipe(writerRoutesSchema),
  // The off switch of the memory of built-in storytellers (API-86).
  STORYTELLER_REVISION_CACHE: z.enum(['on', 'off']).default('on'),
  // How many participant streams the process holds open (API-141); unset is Story Play's number.
  API_STORY_STREAMS_PER_PROCESS: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().max(100_000))
    .optional(),
  // Listed so that they count towards a partial set; readObjectStorageConfig parses them.
  OBJECT_STORAGE_BUCKET: z.string().optional(),
  OBJECT_STORAGE_REGION: z.string().optional(),
  OBJECT_STORAGE_ENDPOINT: z.string().optional(),
  OBJECT_STORAGE_PREFIX: z.string().optional(),
  OBJECT_STORAGE_FORCE_PATH_STYLE: z.string().optional(),
  OFFSCREEN_DEPLOYMENT: offscreenDeploymentSchema.optional(),
});

/** What two of them allow together: scripted answers are for development only. */
export const storyDeploymentSchema = storyEnvSchema
  .pick({ WRITER_ROUTES: true, OFFSCREEN_DEPLOYMENT: true })
  .superRefine((env, context) => {
    if (
      env.WRITER_ROUTES.scripted !== undefined &&
      env.OFFSCREEN_DEPLOYMENT !== 'development-poc'
    ) {
      context.addIssue({ code: 'custom', path: ['WRITER_ROUTES'] });
      context.addIssue({ code: 'custom', path: ['OFFSCREEN_DEPLOYMENT'] });
    }
  });

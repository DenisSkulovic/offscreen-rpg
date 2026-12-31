import type { RepairConfig } from '@offscreen/billing';
import { findRedisConfig } from '@offscreen/cache';
import type { ObjectStorageConfig } from '@offscreen/object-storage';
import {
  inspectionConfigSchema,
  offscreenDeploymentSchema,
  writerRoutesSchema,
  type WriterRoutes,
} from '@offscreen/story-play/schemas';
import {
  LONGEST_STEP_TRY_MS,
  STEP_DEADLINE_MS,
} from '@offscreen/story-play/worker';
import { readKeyRing } from '@offscreen/temporal-payloads';
import { z } from 'zod';
import { chooseRoles } from './role-names.rules.js';

const digits = z.string().regex(/^\d+$/).transform(Number);

const text = z.string().min(1);

const SECONDS_PER_UNIT: Readonly<Record<string, number>> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
};

/** A period such as `72h` or `3d`, in seconds. */
const period = z
  .string()
  .regex(/^[1-9]\d{0,8}[smhd]$/)
  .transform(
    (value) =>
      Number(value.slice(0, -1)) * (SECONDS_PER_UNIT[value.slice(-1)] ?? 0),
  );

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
    const redis = findRedisConfig({ REDIS_URL: value });
    if (redis === undefined) {
      context.addIssue({ code: 'custom' });
      return z.NEVER;
    }
    return redis.url;
  } catch {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

// The key ring's format belongs to its owner, which names the variable and never its value.
const payloadKeyRing = z.string().transform((value, context) => {
  try {
    return readKeyRing({ PAYLOAD_CODEC_KEYS: value });
  } catch {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
});

/** The compiled roles, by name. */
export const ROLE_NAMES = ['story-play', 'billing'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

const roleNames = z.string().transform((value, context) => {
  const chosen = chooseRoles(value, ROLE_NAMES);
  if (chosen === undefined) {
    context.addIssue({ code: 'custom' });
    return z.NEVER;
  }
  return chosen;
});

/** The host's own settings, asked once whatever the roles: the end of a stop and the health surface. */
const hostShape = {
  // Stopped units get this long to settle after the drain deadline before the process stops them.
  WORKER_SHUTDOWN_CANCEL_MS: digits
    .pipe(z.number().int().min(1_000).max(600_000))
    .prefault('30000'),
  // What the drain and the cancellation leave of the release's grace period, less telemetry's flush.
  WORKER_SHUTDOWN_CLEANUP_MS: digits
    .pipe(z.number().int().min(1_000).max(600_000))
    .prefault('20000'),
  HEALTH_HOST: text.default('127.0.0.1'),
  HEALTH_READY_TIMEOUT_MS: digits
    .pipe(z.number().int().min(100).max(60_000))
    .prefault('2000'),
  HEALTH_PORT: digits.pipe(z.number().int().min(0).max(65535)).prefault('8081'),
};

/** What a process asks whatever it runs: its roles and the host's own settings. */
export const hostSchema = z.object({ WORKER_ROLES: roleNames, ...hostShape });

/** What the role `story-play` asks, the host's settings that it reads itself among them. */
export const storyPlaySchema = z.object({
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
  // How long histories are kept and when stored payloads expire, as the deployment applies them.
  TEMPORAL_HISTORY_RETENTION: period.optional(),
  TEMPORAL_PAYLOAD_EXPIRY: period.optional(),
  WORKER_DEPLOYMENT_NAME: text,
  WORKER_BUILD_ID: text,
  WORKFLOW_BUNDLE_PATH: text.optional(),
  PAYLOAD_CODEC_KEYS: payloadKeyRing,
  WRITER_ROUTES: json.pipe(writerRoutesSchema),
  // The off switch of the memory of built-in storytellers (WRK-66).
  STORYTELLER_REVISION_CACHE: z.enum(['on', 'off']).default('on'),
  MODELS_API_KEY: text.optional(),
  MODELS_SCRIPT_MODULE: text.optional(),
  WORKER_ACTIVITY_SLOTS: digits
    .pipe(z.number().int().min(1).max(500))
    .prefault('20'),
  // The Temporal SDK needs at least two Workflow task slots with its cache on.
  WORKER_WORKFLOW_SLOTS: digits
    .pipe(z.number().int().min(2).max(500))
    .prefault('40'),
  WORKER_SHUTDOWN_GRACE_MS: digits
    .pipe(
      z
        .number()
        .int()
        .min(LONGEST_STEP_TRY_MS + 1)
        .max(3_600_000),
    )
    .prefault(String(STEP_DEADLINE_MS + 60_000)),
  ...hostShape,
});

/** What the command that corrects costs asks, beside the database (WRK-99). */
export const costChoreSchema = storyPlaySchema.pick({
  WRITER_ROUTES: true,
  MODELS_API_KEY: true,
  MODELS_SCRIPT_MODULE: true,
});

/** What the command that clears pictures asks, beside the database and object storage (WRK-99). */
export const pictureChoreSchema = storyPlaySchema.pick({
  OFFSCREEN_DEPLOYMENT: true,
});

// Names a virtual host and a user of the broker, with its password.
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

/** What the role `billing` asks; no webhook secret, because it receives nothing from Stripe. */
export const billingSchema = z.object({
  RABBITMQ_URL: brokerUrl,
  DATABASE_URL: text,
  // Test-mode keys only; Billing refuses any other.
  STRIPE_SECRET_KEY: text,
  STRIPE_MEMBERSHIP_PRICE_ID: text,
  // Above the time one message's calls to Stripe may take (BIL-203).
  BILLING_WORKER_DRAIN_MS: digits
    .pipe(z.number().int().min(45_001).max(3_600_000))
    .prefault('60000'),
  BILLING_WORKER_PREFETCH: digits
    .pipe(z.number().int().min(1).max(50))
    .prefault('5'),
  ...hostShape,
});

export interface BillingSettings extends z.output<typeof billingSchema> {
  readonly repair: RepairConfig;
}

export type HostSettings = Readonly<z.output<z.ZodObject<typeof hostShape>>>;

export interface StoryPlaySettings extends z.output<typeof storyPlaySchema> {
  readonly writerRoutes: WriterRoutes;
  readonly objectStorage: ObjectStorageConfig;
}

/** A role that the settings name, with its own settings. */
export type ChosenRole =
  | { readonly name: 'story-play'; readonly settings: StoryPlaySettings }
  | { readonly name: 'billing'; readonly settings: BillingSettings };

export interface WorkerConfig {
  readonly host: HostSettings;
  readonly roles: readonly ChosenRole[];
}

import { findRepairConfig } from '@offscreen/billing';
import { readObjectStorageConfig } from '@offscreen/object-storage';
import { LONGEST_STORY_EXECUTION_MS } from '@offscreen/story-play/worker';
import type { z } from 'zod';
import { ConfigurationError } from './env.errors.js';
import {
  billingSchema,
  costChoreSchema,
  hostSchema,
  pictureChoreSchema,
  storyPlaySchema,
  type BillingSettings,
  type ChosenRole,
  type RoleName,
  type StoryPlaySettings,
  type WorkerConfig,
} from './env.schema.js';

type Settings = z.output<typeof storyPlaySchema>;

const isDevelopment = (env: Settings) =>
  env.OFFSCREEN_DEPLOYMENT === 'development-poc';

/** Staging and production: the deployments that are a release. */
export const isRelease = (env: Pick<Settings, 'OFFSCREEN_DEPLOYMENT'>) =>
  env.OFFSCREEN_DEPLOYMENT === 'production' ||
  env.OFFSCREEN_DEPLOYMENT === 'staging';

/** What the configured routes need to reach their suppliers. */
function refusedForModels(
  env: Pick<
    Settings,
    'WRITER_ROUTES' | 'MODELS_API_KEY' | 'MODELS_SCRIPT_MODULE'
  >,
): string[] {
  const refused: string[] = [];
  if (
    env.WRITER_ROUTES.scripted !== undefined &&
    env.MODELS_SCRIPT_MODULE === undefined
  ) {
    refused.push('MODELS_SCRIPT_MODULE');
  }
  if (
    env.WRITER_ROUTES.live !== undefined &&
    env.MODELS_API_KEY === undefined
  ) {
    refused.push('MODELS_API_KEY');
  }
  return refused;
}

/** The settings a configured route needs beside it, or forbids. */
const refusedForRoutes = (env: Settings): string[] => [
  ...(env.WRITER_ROUTES.scripted !== undefined && !isDevelopment(env)
    ? ['WRITER_ROUTES', 'OFFSCREEN_DEPLOYMENT']
    : []),
  ...refusedForModels(env),
];

const refusedForInspection = (env: Settings): string[] =>
  env.DEV_INSPECTORS !== undefined && !isDevelopment(env)
    ? ['DEV_INSPECTORS']
    : [];

/** Private text never travels on the cache's credentials. */
function refusedForPreview(env: Settings): string[] {
  if (env.PREVIEW_REDIS_URL === undefined) {
    return [];
  }
  const sharesUser =
    env.REDIS_URL !== undefined &&
    new URL(env.REDIS_URL).username === new URL(env.PREVIEW_REDIS_URL).username;
  return !isDevelopment(env) || sharesUser ? ['PREVIEW_REDIS_URL'] : [];
}

const refusedForBundle = (env: Settings): string[] =>
  isRelease(env) && env.WORKFLOW_BUNDLE_PATH === undefined
    ? ['WORKFLOW_BUNDLE_PATH']
    : [];

const DAY_SECONDS = 86_400;
/** The bound for an erased story (privacy and data lifecycle). */
const ERASURE_BOUND_SECONDS = 7 * DAY_SECONDS;
/** What deleting an expired history or payload may itself take. */
const DELETION_SECONDS = DAY_SECONDS;

/**
 * A release writes stories, as every Worker with a writer route does, only where the copies that
 * durable execution holds expire inside the bound, and no payload before it was last needed.
 */
function refusedForExpiry(env: Settings): string[] {
  if (!isRelease(env)) {
    return [];
  }
  const {
    TEMPORAL_HISTORY_RETENTION: history,
    TEMPORAL_PAYLOAD_EXPIRY: payload,
  } = env;
  // A period the shape refused arrives here as its text: it is named already, and is not compared.
  if (typeof history !== 'number' || typeof payload !== 'number') {
    return [
      ...(history === undefined ? ['TEMPORAL_HISTORY_RETENTION'] : []),
      ...(payload === undefined ? ['TEMPORAL_PAYLOAD_EXPIRY'] : []),
    ];
  }
  // The limits that the executions really start with.
  const run = LONGEST_STORY_EXECUTION_MS / 1_000;
  const outlivesBound =
    run + Math.max(history, payload) + DELETION_SECONDS > ERASURE_BOUND_SECONDS;
  const expiresWhileNeeded = payload <= run + history;
  return outlivesBound || expiresWhileNeeded
    ? ['TEMPORAL_HISTORY_RETENTION', 'TEMPORAL_PAYLOAD_EXPIRY']
    : [];
}

/** Story Play's settings, with the refusals that depend on two of them. */
const storyPlayChecked = storyPlaySchema.superRefine((env, context) => {
  for (const name of [
    ...refusedForRoutes(env),
    ...refusedForInspection(env),
    ...refusedForPreview(env),
    ...refusedForBundle(env),
    ...refusedForExpiry(env),
  ]) {
    context.addIssue({ code: 'custom', path: [name] });
  }
});

function readObjectStorage(env: Record<string, string | undefined>) {
  try {
    return readObjectStorageConfig(env);
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const costChoreChecked = costChoreSchema.superRefine((env, context) => {
  for (const name of refusedForModels(env)) {
    context.addIssue({ code: 'custom', path: [name] });
  }
});

/** Throws with the names of what any of the schemas refuses, each once, and with no value (WRK-2). */
export function refuseTogether(
  env: Record<string, string | undefined>,
  schemas: readonly z.ZodType[],
): void {
  const names = new Set(
    schemas.flatMap(
      (schema) =>
        schema.safeParse(env).error?.issues.map((issue) => issue.path[0]) ?? [],
    ),
  );
  if (names.size > 0) {
    throw new ConfigurationError(
      `Invalid Worker configuration: ${[...names].join(', ')}`,
    );
  }
}

/** The settings of Story Play, which the schemas have accepted. */
function readStoryPlaySettings(
  env: Record<string, string | undefined>,
): StoryPlaySettings {
  const data = storyPlayChecked.parse(env);
  return {
    ...data,
    writerRoutes: data.WRITER_ROUTES,
    objectStorage: readObjectStorage(env),
  };
}

export function readCostChoreSettings(env: Record<string, string | undefined>) {
  refuseTogether(env, [costChoreChecked]);
  const data = costChoreChecked.parse(env);
  return { ...data, writerRoutes: data.WRITER_ROUTES };
}

export function readPictureChoreSettings(
  env: Record<string, string | undefined>,
) {
  refuseTogether(env, [pictureChoreSchema]);
  return {
    ...pictureChoreSchema.parse(env),
    objectStorage: readObjectStorage(env),
  };
}

/** The two settings of the billing role that Billing reads itself. */
const toStripeSettings = (env: z.output<typeof billingSchema>) => ({
  STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY,
  STRIPE_MEMBERSHIP_PRICE_ID: env.STRIPE_MEMBERSHIP_PRICE_ID,
});

/** The setting that Billing refuses, which its message names first. */
function refusedForStripe(env: z.output<typeof billingSchema>): string[] {
  try {
    findRepairConfig(toStripeSettings(env));
    return [];
  } catch (error) {
    return [String(error instanceof Error && error.message.split(' ')[0])];
  }
}

const billingChecked = billingSchema.superRefine((env, context) => {
  for (const name of refusedForStripe(env)) {
    context.addIssue({ code: 'custom', path: [name] });
  }
});

/** The settings of the billing role, which the schema has accepted. */
function readBillingSettings(
  env: Record<string, string | undefined>,
): BillingSettings {
  const data = billingChecked.parse(env);
  const repair = findRepairConfig(toStripeSettings(data));
  if (repair === undefined) {
    throw new ConfigurationError('Invalid Worker configuration: billing');
  }
  return { ...data, repair };
}

/** What each compiled role refuses, and how it is read. */
const ROLES: Record<
  RoleName,
  {
    schema: z.ZodType;
    read: (env: Record<string, string | undefined>) => ChosenRole;
  }
> = {
  'story-play': {
    schema: storyPlayChecked,
    read: (env) => ({
      name: 'story-play',
      settings: readStoryPlaySettings(env),
    }),
  },
  billing: {
    schema: billingChecked,
    read: (env) => ({ name: 'billing', settings: readBillingSettings(env) }),
  },
};

/**
 * The host's settings and those of each chosen role, refused together; a role that is not chosen is
 * asked nothing. Throws with variable names only: the configuration holds credentials.
 */
export function readWorkerConfig(
  env: Record<string, string | undefined>,
): WorkerConfig {
  const names =
    hostSchema.shape.WORKER_ROLES.safeParse(env.WORKER_ROLES).data ?? [];
  refuseTogether(env, [hostSchema, ...names.map((name) => ROLES[name].schema)]);
  return {
    host: hostSchema.parse(env),
    roles: names.map((name) => ROLES[name].read(env)),
  };
}

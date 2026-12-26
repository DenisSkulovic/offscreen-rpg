import { readObjectStorageConfig } from '@offscreen/object-storage';
import { LONGEST_STORY_EXECUTION_MS } from '@offscreen/story-play/worker';
import type { z } from 'zod';
import { ConfigurationError } from './env.errors.js';
import { schema, type WorkerConfig } from './env.schema.js';

type Settings = z.output<typeof schema>;

const isDevelopment = (env: Settings) =>
  env.OFFSCREEN_DEPLOYMENT === 'development-poc';

/** Staging and production: the deployments that are a release. */
export const isRelease = (env: Pick<Settings, 'OFFSCREEN_DEPLOYMENT'>) =>
  env.OFFSCREEN_DEPLOYMENT === 'production' ||
  env.OFFSCREEN_DEPLOYMENT === 'staging';

/** The settings a configured route needs beside it, or forbids. */
function refusedForRoutes(env: Settings): string[] {
  const refused: string[] = [];
  if (env.WRITER_ROUTES.scripted !== undefined) {
    if (!isDevelopment(env)) {
      refused.push('WRITER_ROUTES', 'OFFSCREEN_DEPLOYMENT');
    }
    if (env.MODELS_SCRIPT_MODULE === undefined) {
      refused.push('MODELS_SCRIPT_MODULE');
    }
  }
  if (
    env.WRITER_ROUTES.live !== undefined &&
    env.MODELS_API_KEY === undefined
  ) {
    refused.push('MODELS_API_KEY');
  }
  return refused;
}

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

/** The environment's shape, with the refusals that depend on two settings. */
const checked = schema.superRefine((env, context) => {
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

/** Throws with variable names only: the configuration holds credentials. */
export function readWorkerConfig(
  env: Record<string, string | undefined>,
): WorkerConfig {
  const parsed = checked.safeParse(env);
  if (!parsed.success) {
    const names = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    throw new ConfigurationError(
      `Invalid Worker configuration: ${[...names].join(', ')}`,
    );
  }
  const data = parsed.data;
  const objectStorage = readObjectStorage(env);
  return {
    ...data,
    writerRoutes: data.WRITER_ROUTES,
    objectStorage,
  };
}

// The single checks behind the readers of settings, each of which throws with names only (API-6).
import { findRedisConfig } from '@offscreen/cache';
import type { z } from 'zod';
import { storyEnvSchema } from './env.schema.js';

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

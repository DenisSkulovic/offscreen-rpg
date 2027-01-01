import { readAuthConfig } from '@offscreen/authn';
import { findBillingConfig } from '@offscreen/billing';
import { findRedisConfig } from '@offscreen/cache';
import { readDatabaseConfig } from '@offscreen/db';
import { readObjectStorageConfig } from '@offscreen/object-storage';
import { readTelemetryConfig } from '@offscreen/observability/config';
import {
  hasStorySettings,
  parseEnv,
  refuseRetiredEnvVars,
  requireStoryRedis,
} from './env-check.rules.js';
import { readInspectionConfig, readPreviewSubscriberUrl } from './env.rules.js';
import {
  apiEnvSchema,
  brokerSchema,
  storyDeploymentSchema,
  storyEnvSchema,
} from './env.schema.js';

type Environment = Record<string, string | undefined>;
type Reader = (env: Environment) => unknown;

/** Every reader of settings: its error names what it refuses, and never a value (API-6). */
const READERS: readonly Reader[] = [
  readTelemetryConfig,
  refuseRetiredEnvVars,
  (env) => parseEnv(apiEnvSchema, env),
  findRedisConfig,
  findBillingConfig,
  (env) => findBillingConfig(env) && parseEnv(brokerSchema, env),
  readAuthConfig,
  (env) => readDatabaseConfig(env),
  readInspectionConfig,
  readPreviewSubscriberUrl,
];

/** Those of the story routes, which are read only when one of their settings is present. */
const STORY_READERS: readonly Reader[] = [
  (env) => parseEnv(storyEnvSchema, env),
  (env) => parseEnv(storyDeploymentSchema, env),
  requireStoryRedis,
  readObjectStorageConfig,
];

/** A name of a setting; what follows a dot is a place inside its value. */
const SETTING_NAME = /(?<![.\w])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+/g;
/** What a reader adds about a setting, such as the parameters of an address. */
const REMARK = /\([^)]*\)/g;

/**
 * The names of the settings that a start refuses, of every group and not only of the first
 * (API-95); empty when all are valid. Asked only after a start has failed.
 */
export function findRefusedSettings(env: Environment): string[] {
  const readers = hasStorySettings(env)
    ? [...READERS, ...STORY_READERS]
    : READERS;
  return [...new Set(readers.flatMap((read) => findRefusedBy(read, env)))];
}

function findRefusedBy(read: Reader, env: Environment): string[] {
  try {
    read(env);
    return [];
  } catch (error) {
    const text = error instanceof Error ? error.message : '';
    return text.replace(REMARK, '').match(SETTING_NAME) ?? [];
  }
}

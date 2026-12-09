// Child environments are explicit allowlists built from nothing: no parent variable except PATH, HOME,
// LANG and TMPDIR reaches a stack process.
//
// Names and formats follow `apps/api/src/config/env.schema.ts` (the story set is complete or absent) and
// `apps/worker/src/config/env.schema.ts`.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FundingRoute } from './funding';
import {
  toWorkbenchEnvs,
  type ServiceEnvs,
  type WorkbenchEnvInput,
} from './workbench-profile';
import { REPO_ROOT } from './workspace';

export const TASK_QUEUE = 'story-play-e2e';
export const DEPLOYMENT_NAME = 'story-play-e2e';
export const BUILD_ID = 'e2e-1';

export interface ObjectStorageTarget {
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export interface EnvInput {
  readonly origin: string;
  readonly apiPort: number;
  readonly workerHealthPort: number;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly objectStorage: ObjectStorageTarget;
  /** The scripted model appends one line per call. */
  readonly modelLog: string;
  readonly temporalAddress: string;
  readonly namespace: string;
  readonly workDir: string;
  readonly egressLog: string;
  readonly authSecret: string;
  /** Preset Usage account ids the test-only funding source answers for. */
  readonly fundedAccountIds: readonly string[];
  /** Extra settled settings for a case, for example DEV_INSPECTORS; `undefined` removes a default. */
  readonly overrides?: Record<string, string | undefined>;
  /** Present only for the workbench profile. */
  readonly workbench?: WorkbenchEnvInput;
}

export function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'HOME', 'LANG', 'TMPDIR']) {
    const value = process.env[name];
    if (value) {
      env[name] = value;
    }
  }
  return {
    ...env,
    NEXT_TELEMETRY_DISABLED: '1',
    TURBO_TELEMETRY_DISABLED: '1',
    OTEL_SDK_DISABLED: 'true',
  };
}

function guarded(egressLog: string): Record<string, string> {
  const preload = pathToFileURL(
    join(REPO_ROOT, 'apps/web/e2e/support/egress-guard.ts'),
  ).href;
  return {
    ...baseEnv(),
    NODE_OPTIONS: `--import=${preload}`,
    OFFSCREEN_E2E_EGRESS_LOG: egressLog,
  };
}

// Both key rings are unpadded base64url.
const key = () => randomBytes(32).toString('base64url');

// Shared with the local development environment (infra/development).
export const SCRIPTED_WRITER_ROUTE = JSON.parse(
  readFileSync(
    join(REPO_ROOT, 'infra/development/scripted-route.json'),
    'utf8',
  ),
) as FundingRoute;

/** E2E stack: scripted writer route only (provider-free). */
export const WRITER_ROUTES = JSON.stringify({
  scripted: SCRIPTED_WRITER_ROUTE,
});

export function serviceEnvs(input: EnvInput): ServiceEnvs {
  const codecKeys = JSON.stringify({
    current: { id: 'e2e', key: key() },
    previous: [],
  });
  // What the API's story routes and the Worker must agree on.
  const shared: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL: input.databaseUrl,
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    TEMPORAL_ADDRESS: input.temporalAddress,
    TEMPORAL_NAMESPACE: input.namespace,
    TEMPORAL_TASK_QUEUE: TASK_QUEUE,
    PAYLOAD_CODEC_KEYS: codecKeys,
    WRITER_ROUTES,
    OBJECT_STORAGE_BUCKET: input.objectStorage.bucket,
    OBJECT_STORAGE_REGION: 'us-east-1',
    OBJECT_STORAGE_ENDPOINT: input.objectStorage.endpoint,
    OBJECT_STORAGE_PREFIX: input.namespace,
    OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
    AWS_ACCESS_KEY_ID: input.objectStorage.accessKeyId,
    AWS_SECRET_ACCESS_KEY: input.objectStorage.secretAccessKey,
    // Test-only funding; refused unless development-poc with a scripted writer route.
    STORY_SYNTHETIC_FUNDING: 'enabled',
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: input.fundedAccountIds.join(','),
  };
  const merged = (env: Record<string, string>): Record<string, string> => {
    const result = { ...env };
    for (const [name, value] of Object.entries(input.overrides ?? {})) {
      if (value === undefined) {
        delete result[name];
      } else {
        result[name] = value;
      }
    }
    return result;
  };

  const api = merged({
    ...guarded(input.egressLog),
    ...shared,
    REDIS_URL: input.redisUrl,
    OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc',
    API_HOST: '127.0.0.1',
    API_PORT: String(input.apiPort),
    APP_ORIGIN: input.origin,
    BETTER_AUTH_SECRET: input.authSecret,
    // Required by the unchanged AuthN schema; GitHub is never contacted.
    GITHUB_CLIENT_ID: 'e2e-unused',
    GITHUB_CLIENT_SECRET: 'e2e-unused',
    STORY_QUOTE_TTL: '600',
    STORY_QUOTE_KEYS: JSON.stringify({
      current: { kid: 'e2e', key: key() },
      previous: [],
    }),
    STARTER_CONTENT_DIR: join(REPO_ROOT, 'content/starter'),
  });
  const worker = merged({
    ...guarded(input.egressLog),
    ...shared,
    WORKER_ROLE: 'story-play',
    HEALTH_HOST: '127.0.0.1',
    HEALTH_PORT: String(input.workerHealthPort),
    WORKER_DEPLOYMENT_NAME: DEPLOYMENT_NAME,
    WORKER_BUILD_ID: BUILD_ID,
    MODELS_SCRIPT_MODULE: join(
      REPO_ROOT,
      input.workbench
        ? 'apps/web/e2e/support/workbench-scripted-model.mjs'
        : 'infra/development/scripted-model.mjs',
    ),
    OFFSCREEN_E2E_MODEL_LOG: input.modelLog,
  });
  const web = merged({
    ...guarded(input.egressLog),
    NODE_ENV: 'production',
    API_INTERNAL_URL: 'http://game-api:3001',
    OFFSCREEN_E2E_HOST_ALIAS: `game-api:3001=127.0.0.1:${input.apiPort}`,
    APP_ORIGIN: input.origin,
  });
  const envs = { api, worker, web };
  return input.workbench ? toWorkbenchEnvs(envs, input.workbench) : envs;
}

export const newSecret = () => randomBytes(32).toString('hex');

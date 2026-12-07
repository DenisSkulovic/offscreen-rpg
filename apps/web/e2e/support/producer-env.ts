// Child environments are explicit allowlists built from nothing: no parent variable except PATH, HOME,
// LANG and TMPDIR reaches a stack process.
//
// SETTLED names: existing source (API, AuthN, DB, cache), the W6-11 card (WORKER_ROLE, MODELS_TRANSPORT,
// OFFSCREEN_*, BETTER_AUTH_SECRET) and W6-08 T01 (STORY_QUOTE_*, STARTER_CONTENT_DIR).
// ASSUMED names (marked below): W6-07 T06 and W6-08 name the settings but not the variables. Reconcile with
// `apps/worker/src/config/env.schema.ts` and the API schema once those are joined.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from './workspace';

export const TASK_QUEUE = 'story-play-e2e';
export const DEPLOYMENT_NAME = 'story-play-e2e';
export const BUILD_ID = 'e2e-1';

export interface EnvInput {
  readonly origin: string;
  readonly apiPort: number;
  readonly workerHealthPort: number;
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly temporalAddress: string;
  readonly namespace: string;
  readonly workDir: string;
  readonly egressLog: string;
  readonly authSecret: string;
  /** Extra settled settings for a case, for example DEV_INSPECTORS; `undefined` removes a default. */
  readonly overrides?: Record<string, string | undefined>;
}

export function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'HOME', 'LANG', 'TMPDIR']) {
    const value = process.env[name];
    if (value) env[name] = value;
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

const key = () => randomBytes(32).toString('base64');

export function serviceEnvs(input: EnvInput) {
  const codecKeys = JSON.stringify({
    current: { id: 'e2e', key: key() },
    previous: [],
  }); // ASSUMED shape
  const shared: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL: input.databaseUrl,
    REDIS_URL: input.redisUrl,
    MODELS_TRANSPORT: 'scripted',
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc',
    TEMPORAL_ADDRESS: input.temporalAddress, // ASSUMED
    TEMPORAL_NAMESPACE: input.namespace, // ASSUMED
    TEMPORAL_TASK_QUEUE: TASK_QUEUE, // ASSUMED
    TEMPORAL_PAYLOAD_KEYS: codecKeys, // ASSUMED
    OBJECT_STORAGE_LOCAL_ROOT: join(input.workDir, 'objects'), // ASSUMED
  };
  const merged = (env: Record<string, string>): Record<string, string> => {
    const result = { ...env };
    for (const [name, value] of Object.entries(input.overrides ?? {})) {
      if (value === undefined) delete result[name];
      else result[name] = value;
    }
    return result;
  };

  const api = merged({
    ...guarded(input.egressLog),
    ...shared,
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
    STARTER_CONTENT_DIR: join(REPO_ROOT, 'content/starter'), // ASSUMED path
  });
  const worker = merged({
    ...guarded(input.egressLog),
    ...shared,
    WORKER_ROLE: 'story-play',
    WORKER_HEALTH_PORT: String(input.workerHealthPort), // ASSUMED
    TEMPORAL_DEPLOYMENT_NAME: DEPLOYMENT_NAME, // ASSUMED
    TEMPORAL_BUILD_ID: BUILD_ID, // ASSUMED
  });
  const web = merged({
    ...guarded(input.egressLog),
    NODE_ENV: 'production',
    API_INTERNAL_URL: 'http://game-api:3001',
    OFFSCREEN_E2E_HOST_ALIAS: `game-api:3001=127.0.0.1:${input.apiPort}`,
    APP_ORIGIN: input.origin,
  });
  return { api, worker, web };
}

export const newSecret = () => randomBytes(32).toString('hex');

// Child environments are explicit allowlists built from nothing: of the parent only PATH, HOME, LANG,
// TMPDIR and what pnpm needs to know its installation (CI, PNPM_HOME) reach a stack process.
//
// Names and formats follow `apps/api/src/config/env.schema.ts` (the story set is complete or absent) and
// `apps/worker/src/config/env.schema.ts`.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serverCoverageEnv } from './coverage';
import { MEMBERSHIP_PRICE, WEBHOOK_SECRET } from './stripe';
import { writeStarterContent } from './starter-content';
import { REPO_ROOT } from './workspace';

export const TASK_QUEUE = 'story-play-e2e';
export const DEPLOYMENT_NAME = 'story-play-e2e';
export const BUILD_ID = 'e2e-1';
/** The one operator of local Admin, named to the API when it starts. */
export const OPERATOR_ID = 'e2e-operator';

interface ObjectStorageTarget {
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

export interface EnvInput {
  readonly origin: string;
  readonly apiPort: number;
  readonly workerHealthPort: number;
  readonly stripePort: number;
  readonly databaseUrl: string;
  readonly allowanceUrl: string;
  readonly redisUrl: string;
  /** The broker of the test services, as its administrator names it. */
  readonly rabbitmqUrl: string;
  readonly objectStorage: ObjectStorageTarget;
  readonly temporalAddress: string;
  readonly namespace: string;
  readonly workDir: string;
  readonly egressLog: string;
  readonly authSecret: string;
}

export interface ServiceEnvs {
  readonly api: Record<string, string>;
  readonly worker: Record<string, string>;
  readonly web: Record<string, string>;
}

export function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  // pnpm reads CI and PNPM_HOME: without them it takes the installation for another store's.
  for (const name of [
    'PATH',
    'HOME',
    'LANG',
    'TMPDIR',
    'CI',
    'PNPM_HOME',
    'E2E_COVERAGE',
  ]) {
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

/** Node's option that loads a file of this folder before the program. */
const preload = (file: string) =>
  `--import=${pathToFileURL(join(REPO_ROOT, 'apps/web/e2e/support', file)).href}`;

function guarded(egressLog: string): Record<string, string> {
  return {
    ...baseEnv(),
    NODE_OPTIONS: preload('egress-guard.ts'),
    OFFSCREEN_E2E_EGRESS_LOG: egressLog,
    ...serverCoverageEnv(),
  };
}

// Both key rings are unpadded base64url.
const key = () => randomBytes(32).toString('base64url');

// Shared with the local development environment (infra/development).
const SCRIPTED_WRITER_ROUTE: unknown = JSON.parse(
  readFileSync(
    join(REPO_ROOT, 'infra/development/scripted-route.json'),
    'utf8',
  ),
);

/** E2E stack: scripted writer route only (provider-free). */
export const WRITER_ROUTES = JSON.stringify({
  scripted: SCRIPTED_WRITER_ROUTE,
});

/**
 * A program's own login of the test services' broker, on the virtual host of the topology. The
 * password stays: the test services give every login the same one (`rabbitmq-test-users.json`).
 */
function brokerUrl(administrator: string, user: string): string {
  const url = new URL(administrator);
  url.username = user;
  url.pathname = '/billing';
  return url.href;
}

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
  };
  // What the API and the Worker need to reach Stripe's stand-in and nothing else.
  const stripe = {
    NODE_OPTIONS: `${preload('egress-guard.ts')} ${preload('stripe-route.ts')}`,
    OFFSCREEN_E2E_STRIPE_PORT: String(input.stripePort),
    STRIPE_SECRET_KEY: 'sk_test_e2e',
    STRIPE_MEMBERSHIP_PRICE_ID: MEMBERSHIP_PRICE,
  };
  const api = {
    ...guarded(input.egressLog),
    ...shared,
    ...stripe,
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    RABBITMQ_URL: brokerUrl(input.rabbitmqUrl, 'api'),
    REDIS_URL: input.redisUrl,
    API_HOST: '127.0.0.1',
    API_PORT: String(input.apiPort),
    // The gateway.
    API_TRUSTED_PROXY_HOPS: '1',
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
    STARTER_CONTENT_DIR: writeStarterContent(input.workDir),
    ADMIN_DATABASE_URL: input.allowanceUrl,
    OFFSCREEN_E2E_OPERATOR: OPERATOR_ID,
  };
  const worker = {
    ...guarded(input.egressLog),
    ...shared,
    ...stripe,
    WORKER_ROLES: 'story-play,billing',
    RABBITMQ_URL: brokerUrl(input.rabbitmqUrl, 'billing-worker'),
    // A publication's notice reaches the API's event streams through Redis (CA-24).
    REDIS_URL: input.redisUrl,
    HEALTH_HOST: '127.0.0.1',
    HEALTH_PORT: String(input.workerHealthPort),
    WORKER_DEPLOYMENT_NAME: DEPLOYMENT_NAME,
    WORKER_BUILD_ID: BUILD_ID,
    MODELS_SCRIPT_MODULE: join(
      REPO_ROOT,
      'apps/web/e2e/support/scripted-writer.ts',
    ),
  };
  const web = {
    ...guarded(input.egressLog),
    NODE_ENV: 'production',
    API_INTERNAL_URL: 'http://game-api:3001',
    OFFSCREEN_E2E_HOST_ALIAS: `game-api:3001=127.0.0.1:${String(input.apiPort)}`,
    APP_ORIGIN: input.origin,
  };
  return { api, worker, web };
}

export const newSecret = () => randomBytes(32).toString('hex');

// W6-11 T01 step 2. Pure checks that run before anything is started or built. No relative imports:
// `harness.unit.mjs` loads this file with Node's type stripping.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Pinned Temporal CLI 1.10.1; `harness.unit.mjs` asserts equality with the models durable fixture. */
export const TEMPORAL_CLI_SHA256 =
  '960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a';

export const REQUIRED_ENV = [
  'DB_TEST_ADMIN_URL',
  'CACHE_TEST_REDIS_URL',
  'TEMPORAL_CLI',
  // A disposable loopback S3 service with an existing bucket.
  'E2E_S3_ENDPOINT',
  'E2E_S3_BUCKET',
  'E2E_S3_ACCESS_KEY_ID',
  'E2E_S3_SECRET_ACCESS_KEY',
] as const;

const PROVIDER_KEY =
  /^(OPENROUTER|OPENAI|ANTHROPIC|GOOGLE|GEMINI|MISTRAL|COHERE|GROQ|XAI|DEEPSEEK|TOGETHER|FIREWORKS|AZURE_OPENAI)_(.*_)?(API_KEY|KEY|TOKEN|AUTH_TOKEN)$/;

/** Source that must exist before a stack can be assembled. Absent means a predecessor is not joined. */
export const PRODUCER_FILES = [
  'apps/worker/src/roles/story-play.ts',
  'apps/worker/src/config/env.schema.ts',
];

export interface Preconditions {
  readonly adminUrl: string;
  readonly redisUrl: string;
  readonly temporalCli: string;
  readonly objectStorage: {
    readonly endpoint: string;
    readonly bucket: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
  };
}

export class NotRunError extends Error {
  constructor(reason: string) {
    super(`NOT RUN: ${reason}`);
    this.name = 'NotRunError';
  }
}

export function isLoopbackUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname);
}

/** Throws with variable names only; values may carry credentials. */
export function checkPreconditions(
  env: Record<string, string | undefined>,
  repoRoot: string,
): Preconditions {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new NotRunError(`unset ${missing.join(', ')}`);
  }

  const keys = Object.keys(env).filter(
    (name) => PROVIDER_KEY.test(name) && env[name],
  );
  if (keys.length > 0) {
    throw new NotRunError(`provider credentials present: ${keys.join(', ')}`);
  }

  const required = (name: (typeof REQUIRED_ENV)[number]) => env[name] ?? '';
  const adminUrl = required('DB_TEST_ADMIN_URL');
  const redisUrl = required('CACHE_TEST_REDIS_URL');
  const temporalCli = required('TEMPORAL_CLI');
  const endpoint = required('E2E_S3_ENDPOINT');
  const bucket = required('E2E_S3_BUCKET');
  const id = required('E2E_S3_ACCESS_KEY_ID');
  const secret = required('E2E_S3_SECRET_ACCESS_KEY');
  for (const [name, value] of [
    ['DB_TEST_ADMIN_URL', adminUrl],
    ['CACHE_TEST_REDIS_URL', redisUrl],
    ['E2E_S3_ENDPOINT', endpoint],
  ] as const) {
    if (!isLoopbackUrl(value)) {
      throw new NotRunError(`${name} is not a loopback URL`);
    }
  }
  if (!temporalCli.startsWith('/') || !existsSync(temporalCli)) {
    throw new NotRunError('TEMPORAL_CLI is not an existing absolute path');
  }
  if (
    createHash('sha256').update(readFileSync(temporalCli)).digest('hex') !==
    TEMPORAL_CLI_SHA256
  ) {
    throw new NotRunError('TEMPORAL_CLI digest differs from the pinned CLI');
  }
  const absent = PRODUCER_FILES.filter(
    (file) => !existsSync(join(repoRoot, file)),
  );
  if (absent.length > 0) {
    throw new NotRunError(`predecessor source missing: ${absent.join(', ')}`);
  }

  return {
    adminUrl,
    redisUrl,
    temporalCli,
    objectStorage: {
      endpoint,
      bucket,
      accessKeyId: id,
      secretAccessKey: secret,
    },
  };
}

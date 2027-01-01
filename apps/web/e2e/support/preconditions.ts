// W6-11 T01 step 2. Pure checks that run before anything is started or built.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

/** Pinned Temporal CLI 1.10.2; `harness.test.ts` asserts that the test services provide it. */
export const TEMPORAL_CLI_SHA256 =
  '85869e84e4c88e22f82aa85fe723687d7bd3c81f87564e03bfe2ae5cbc141a29';

export const REQUIRED_ENV = [
  'DB_TEST_ADMIN_URL',
  'DB_TEST_MIGRATIONS',
  'CACHE_TEST_REDIS_URL',
  'RABBITMQ_TEST_URL',
  'TEMPORAL_CLI',
  // A disposable loopback S3 service with an existing bucket.
  'E2E_S3_ENDPOINT',
  'E2E_S3_BUCKET',
  'E2E_S3_ACCESS_KEY_ID',
  'E2E_S3_SECRET_ACCESS_KEY',
] as const;

const PROVIDER_KEY =
  /^(OPENROUTER|OPENAI|ANTHROPIC|GOOGLE|GEMINI|MISTRAL|COHERE|GROQ|XAI|DEEPSEEK|TOGETHER|FIREWORKS|AZURE_OPENAI)_(.*_)?(API_KEY|KEY|TOKEN|AUTH_TOKEN)$/;

export interface Preconditions {
  readonly adminUrl: string;
  /** The folder the stack's database is made from. */
  readonly migrations: string;
  readonly redisUrl: string;
  readonly rabbitmqUrl: string;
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
export function checkNoProviderKey(
  env: Record<string, string | undefined>,
): void {
  const keys = Object.keys(env).filter(
    (name) => PROVIDER_KEY.test(name) && env[name],
  );
  if (keys.length > 0) {
    throw new NotRunError(
      `provider credentials present: ${keys.join(', ')}. Leave them out: unset ${keys.join(' ')}`,
    );
  }
}

/** Where the run's own services are, checked before anything uses them. */
export function checkPreconditions(
  env: Record<string, string | undefined>,
): Preconditions {
  const missing = REQUIRED_ENV.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new NotRunError(`unset ${missing.join(', ')}`);
  }

  const required = (name: (typeof REQUIRED_ENV)[number]) => env[name] ?? '';
  const adminUrl = required('DB_TEST_ADMIN_URL');
  const migrations = required('DB_TEST_MIGRATIONS');
  const redisUrl = required('CACHE_TEST_REDIS_URL');
  const rabbitmqUrl = required('RABBITMQ_TEST_URL');
  const temporalCli = required('TEMPORAL_CLI');
  const endpoint = required('E2E_S3_ENDPOINT');
  const bucket = required('E2E_S3_BUCKET');
  const id = required('E2E_S3_ACCESS_KEY_ID');
  const secret = required('E2E_S3_SECRET_ACCESS_KEY');
  for (const [name, value] of [
    ['DB_TEST_ADMIN_URL', adminUrl],
    ['CACHE_TEST_REDIS_URL', redisUrl],
    ['RABBITMQ_TEST_URL', rabbitmqUrl],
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
  return {
    adminUrl,
    migrations,
    redisUrl,
    rabbitmqUrl,
    temporalCli,
    objectStorage: {
      endpoint,
      bucket,
      accessKeyId: id,
      secretAccessKey: secret,
    },
  };
}

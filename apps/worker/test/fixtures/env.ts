// A complete environment of a Worker that runs the Story Play role, and its routes.
export const liveWriterRoute = {
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-6-luna',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '250000',
    outputMicrousdPerMillionTokens: '750000',
  },
  maxInputTokensPerStep: 922_000,
  reasoning: 'off',
  maxOutputTokensPerStep: 8192,
  capMicrousd: { setup: '1', opening: '1', continuation: '1' },
};
export const scriptedWriterRoute = {
  supplier: 'scripted',
  providerId: 'p',
  modelId: 'm',
  endpoint: 'https://provider.invalid/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxOutputTokensPerStep: 65536,
  capMicrousd: { setup: '1', opening: '1', continuation: '1' },
};
export const WRITER_ROUTES_SCRIPTED = JSON.stringify({
  scripted: scriptedWriterRoute,
});
export const WRITER_ROUTES_LIVE = JSON.stringify({ live: liveWriterRoute });

/** Scripted, in development; it needs a database setting before its role is composed. */
export const env = {
  WORKER_ROLES: 'story-play',
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  TEMPORAL_ADDRESS: '127.0.0.1:1',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'story-play',
  WORKER_DEPLOYMENT_NAME: 'story-play',
  WORKER_BUILD_ID: 'test',
  OBJECT_STORAGE_BUCKET: 'bucket',
  OBJECT_STORAGE_REGION: 'local',
  PAYLOAD_CODEC_KEYS: JSON.stringify({
    current: { id: 'k1', key: Buffer.alloc(32).toString('base64url') },
  }),
  WRITER_ROUTES: WRITER_ROUTES_SCRIPTED,
  MODELS_SCRIPT_MODULE: 'script.ts',
};

export const database = {
  DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
};

/** An environment without the named settings. */
export const without = (
  from: Readonly<Record<string, string>>,
  ...names: string[]
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(from).filter(([name]) => !names.includes(name)),
  );

/** A live route with its key, and no script module. */
export const liveEnv = {
  ...without(env, 'MODELS_SCRIPT_MODULE'),
  WRITER_ROUTES: WRITER_ROUTES_LIVE,
  MODELS_API_KEY: 'k',
};

/** What the role `billing` needs, with invented test-shaped keys; no broker answers it. */
export const billingEnv = {
  WORKER_ROLES: 'billing',
  ...database,
  RABBITMQ_URL: 'amqp://billing-worker:secret-canary@127.0.0.1:1/billing',
  STRIPE_SECRET_KEY: 'sk_test_secretcanary',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_invented',
};

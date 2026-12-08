import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@offscreen/observability';
import { Connection } from '@temporalio/client';
import { createStoryRuntime } from '../dist/src/bootstrap/story-runtime.js';

const starterContentDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../content/starter',
);

const STORY_ENV = {
  STORY_QUOTE_KEYS: JSON.stringify({
    current: { kid: 'k1', key: Buffer.alloc(32, 7).toString('base64url') },
    previous: [],
  }),
  REDIS_URL: 'redis://user:placeholder@127.0.0.1:6379',
  STARTER_CONTENT_DIR: starterContentDir,
  TEMPORAL_ADDRESS: '127.0.0.1:7233',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'story',
  PAYLOAD_CODEC_KEYS: JSON.stringify({
    current: { id: 'k1', key: Buffer.alloc(32, 8).toString('base64url') },
  }),
  MODELS_TRANSPORT: 'scripted',
  WRITER_ROUTE: JSON.stringify({
    transport: 'scripted',
    routeId: 'r',
    routeVersion: '1',
    providerId: 'p',
    modelId: 'm',
    issuer: 'i',
    billingNamespace: 'b',
    endpoint: 'https://provider.invalid/v1/chat/completions',
    priceVersion: '1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '1',
      outputMicrousdPerMillionTokens: '1',
    },
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 65536,
    capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
  }),
  OBJECT_STORAGE_BUCKET: 'bucket',
  OBJECT_STORAGE_REGION: 'region',
};

const LIVE_WRITER_ROUTE = JSON.stringify({
  transport: 'live',
  routeId: 'live',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'i',
  billingNamespace: 'b',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  priceVersion: '1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128000,
  maxPhysicalDispatches: 1,
  maxOutputTokensPerStep: 8192,
  capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
});

const funded = {
  ...STORY_ENV,
  STORY_SYNTHETIC_FUNDING: 'enabled',
  STORY_SYNTHETIC_FUNDING_ACCOUNTS: '22222222-2222-4222-8222-222222222222',
  OFFSCREEN_DEPLOYMENT: 'development-poc',
};

test('startup refuses incompatible synthetic funding', async () => {
  for (const [base, over, message] of [
    [
      funded,
      { MODELS_TRANSPORT: 'live', WRITER_ROUTE: LIVE_WRITER_ROUTE },
      /MODELS_TRANSPORT/,
    ],
    [funded, { MODELS_TRANSPORT: undefined }, /MODELS_TRANSPORT/],
    [funded, { OFFSCREEN_DEPLOYMENT: 'production' }, /OFFSCREEN_DEPLOYMENT/],
    // Synthetic funding metadata without the rest of the story settings.
    [
      {},
      {
        STORY_SYNTHETIC_FUNDING: 'enabled',
        STORY_SYNTHETIC_FUNDING_ACCOUNTS:
          '22222222-2222-4222-8222-222222222222',
        OFFSCREEN_DEPLOYMENT: 'development-poc',
      },
      /requires story settings|Invalid API configuration/,
    ],
  ])
    await assert.rejects(createStoryRuntime({ ...base, ...over }, {}), message);
  assert.deepEqual(await createStoryRuntime({}, {}), {});
});

test('live story settings start without STORY_LIVE_AUTHORIZATION before Temporal connects', async () => {
  const live = {
    ...STORY_ENV,
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    MODELS_TRANSPORT: 'live',
    WRITER_ROUTE: LIVE_WRITER_ROUTE,
  };
  await assert.rejects(
    createStoryRuntime(live, {}),
    (error) =>
      error instanceof Error &&
      !/STORY_LIVE_AUTHORIZATION/.test(error.message) &&
      !/secret-canary/.test(error.message),
  );
});
test('an unreachable Redis writes a fixed warning and nothing from the error', async (t) => {
  // Only Temporal is replaced; the Redis clients are real and find nothing listening.
  t.mock.method(Connection, 'connect', async () => ({
    close: async () => {},
    plugins: [],
    workflowService: {},
  }));
  const lines = [];
  let warned;
  const first = new Promise((resolve) => (warned = resolve));
  const logger = createLogger(
    { serviceName: 'game-api' },
    {
      write: (line) => {
        lines.push(JSON.parse(line));
        warned();
      },
    },
  );
  const runtime = await createStoryRuntime(
    { ...STORY_ENV, REDIS_URL: 'redis://user:secret-canary@127.0.0.1:1' },
    logger,
  );
  try {
    await first;
  } finally {
    await runtime.close();
  }
  for (const line of lines) {
    assert.equal(line.level, 'warn');
    assert.equal(line.msg, 'redis connection error');
    assert.deepEqual(Object.keys(line).sort(), [
      'level',
      'msg',
      'service',
      'time',
    ]);
  }
  assert.doesNotMatch(JSON.stringify(lines), /secret-canary|ECONNREFUSED/);
});

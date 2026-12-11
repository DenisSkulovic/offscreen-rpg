import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@offscreen/observability';
import { Connection } from '@temporalio/client';
import {
  closeProcessRedis,
  openProcessRedis,
} from '../dist/src/bootstrap/process-redis.js';
import { traceIntoExecutions } from '../dist/src/bootstrap/execution-trace.js';
import { createStoryRuntime } from '../dist/src/bootstrap/story-runtime.js';
import { readConfig } from '../dist/src/config/env.schema.js';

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
  WRITER_ROUTES: JSON.stringify({
    scripted: {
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
    },
  }),
  OBJECT_STORAGE_BUCKET: 'bucket',
  OBJECT_STORAGE_REGION: 'region',
};

const LIVE_WRITER_ROUTE = {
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
};

test('without story settings the runtime is empty', async () => {
  assert.deepEqual(await createStoryRuntime({}, {}, undefined), {});
});

test('live story settings fail on the unreachable Temporal, not on funding configuration', async () => {
  const live = {
    ...STORY_ENV,
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    WRITER_ROUTES: JSON.stringify({ live: LIVE_WRITER_ROUTE }),
  };
  await assert.rejects(
    // Temporal is reached before the Redis client is used.
    createStoryRuntime(live, {}, {}),
    (error) => error instanceof Error && !/secret-canary/.test(error.message),
  );
});
test('API-62 an unreachable Redis writes a fixed warning and nothing from the error', async (t) => {
  // Only Temporal is replaced; the Redis connections are real and find nothing listening.
  t.mock.method(Connection, 'connect', async () => ({
    close: async () => {
      void 0;
    },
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
  const env = {
    ...STORY_ENV,
    REDIS_URL: 'redis://user:secret-canary@127.0.0.1:1',
  };
  const redis = openProcessRedis(readConfig(env).redisUrl, logger);
  const runtime = await createStoryRuntime(env, logger, redis);
  try {
    await first;
  } finally {
    await runtime.close();
    closeProcessRedis(redis);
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

test('API-69 the story runtime starts every execution through the trace interceptor', async (t) => {
  t.mock.method(Connection, 'connect', async () => ({
    close: async () => {
      void 0;
    },
    plugins: [],
    workflowService: {},
  }));
  const quiet = { warn: () => undefined };
  const redis = openProcessRedis(readConfig(STORY_ENV).redisUrl, quiet);
  const runtime = await createStoryRuntime(STORY_ENV, quiet, redis);
  try {
    assert.deepEqual(runtime.execution.client.workflow.options.interceptors, [
      traceIntoExecutions,
    ]);
  } finally {
    await runtime.close();
    closeProcessRedis(redis);
  }
});

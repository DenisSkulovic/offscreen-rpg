import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readWorkerConfig } from '../dist/config/env.schema.js';
import { listenHealth } from '../dist/health.js';

const main = new URL('../dist/main.js', import.meta.url).pathname;

const liveWriterRoute = {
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
  maxInputTokensPerStep: 128_000,
  maxPhysicalDispatches: 1,
  maxOutputTokensPerStep: 8192,
  capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
};
const scriptedWriterRoute = {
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
};
const WRITER_ROUTES_SCRIPTED = JSON.stringify({
  scripted: scriptedWriterRoute,
});
const WRITER_ROUTES_LIVE = JSON.stringify({ live: liveWriterRoute });

const valid = {
  WORKER_ROLE: 'story-play',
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
  MODELS_SCRIPT_MODULE: 'script.mjs',
};

const database = {
  DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
};

const start = (env) =>
  spawnSync(process.execPath, [main], {
    encoding: 'utf8',
    timeout: 30_000,
    env,
  });

function refusal(env) {
  const result = start(env);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1);
  assert.deepEqual(
    result.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line).msg),
    ['worker starting', 'worker failed'],
  );
  assert.doesNotMatch(result.stdout + result.stderr, /secret-canary/);
  return result.stderr;
}

const invalid = (name) => `Invalid Worker configuration: ${name}\n`;

test('an empty environment is refused', () => {
  assert.match(refusal({}), /^Invalid Worker configuration: WORKER_ROLE, /);
});

test('scripted routes are refused outside the development deployment', () => {
  for (const OFFSCREEN_DEPLOYMENT of ['production', 'staging'])
    assert.match(
      refusal({ ...valid, OFFSCREEN_DEPLOYMENT, WORKFLOW_BUNDLE_PATH: 'b.js' }),
      /WRITER_ROUTES/,
    );
  const { OFFSCREEN_DEPLOYMENT: _, ...unset } = valid;
  assert.match(refusal(unset), /OFFSCREEN_DEPLOYMENT|WRITER_ROUTES/);
});

test('a grace time not above the provider deadline is refused', () => {
  assert.equal(
    refusal({ ...valid, WORKER_SHUTDOWN_GRACE_MS: '300000' }),
    invalid('WORKER_SHUTDOWN_GRACE_MS'),
  );
});

test('preview and inspection are refused outside their bounds', () => {
  const url = (user) => `redis://${user}:secret-canary@127.0.0.1:1`;
  const deployed = {
    ...valid,
    OFFSCREEN_DEPLOYMENT: 'production',
    WORKFLOW_BUNDLE_PATH: 'b.js',
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  };
  delete deployed.MODELS_SCRIPT_MODULE;
  assert.equal(
    refusal({ ...deployed, PREVIEW_REDIS_URL: url('preview') }),
    invalid('PREVIEW_REDIS_URL'),
  );
  assert.equal(
    refusal({
      ...deployed,
      DEV_INSPECTORS: '00000000-0000-4000-8000-000000000001',
    }),
    invalid('DEV_INSPECTORS'),
  );
  assert.equal(
    refusal({
      ...valid,
      REDIS_URL: url('cache'),
      PREVIEW_REDIS_URL: url('cache'),
    }),
    invalid('PREVIEW_REDIS_URL'),
  );
  assert.equal(
    refusal({ ...valid, PREVIEW_REDIS_URL: url('default') }),
    invalid('PREVIEW_REDIS_URL'),
  );
});

test('writer routes and provider credentials have no default', () => {
  const { WRITER_ROUTES: _, ...env } = valid;
  assert.match(refusal(env), /WRITER_ROUTES/);
  const liveOnly = {
    ...valid,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  };
  delete liveOnly.MODELS_SCRIPT_MODULE;
  assert.equal(
    readWorkerConfig({ ...liveOnly, ...database }).writerRoutes.live?.transport,
    'live',
  );
  const { MODELS_API_KEY: ___, ...missingKey } = {
    ...valid,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
  };
  delete missingKey.MODELS_SCRIPT_MODULE;
  assert.throws(() => readWorkerConfig(missingKey), /MODELS_API_KEY/);
});

test('dual routes parse when live and scripted are both configured', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
  writeFileSync(script, 'export const script = () => new Response();\n');
  const config = readWorkerConfig({
    ...valid,
    ...database,
    WRITER_ROUTES: JSON.stringify({
      live: liveWriterRoute,
      scripted: scriptedWriterRoute,
    }),
    MODELS_API_KEY: 'k',
    MODELS_SCRIPT_MODULE: script,
  });
  assert.equal(config.writerRoutes.live?.transport, 'live');
  assert.equal(config.writerRoutes.scripted?.transport, 'scripted');
});

test('the role names a missing database or script setting', () => {
  assert.equal(
    refusal(valid),
    'Invalid database configuration: DATABASE_URL\n',
  );
  assert.equal(
    refusal({ ...valid, ...database }),
    invalid('MODELS_SCRIPT_MODULE'),
  );
});

test('a complete configuration composes the role and fails without Temporal', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
  writeFileSync(script, 'export const script = () => new Response();\n');
  assert.equal(
    refusal({ ...valid, ...database, MODELS_SCRIPT_MODULE: script }),
    '',
  );
});

test('a telemetry setting is refused before the host loads', () => {
  for (const [env, message] of [
    [
      { OTEL_SDK_DISABLED: 'secret-canary' },
      'Invalid telemetry configuration: OTEL_SDK_DISABLED\n',
    ],
    [{ OTEL_SDK_DISABLED: 'false' }, 'Worker telemetry could not start\n'],
  ]) {
    const result = start(env);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, message);
  }
});

test('health writeHead failure terminates without unhandled rejection', async () => {
  const rejections = [];
  const onRejection = (reason) => {
    rejections.push(reason);
  };
  process.on('unhandledRejection', onRejection);
  try {
    const server = await listenHealth(
      {
        live: () => true,
        started: () => true,
        ready: () => Promise.resolve(true),
      },
      '127.0.0.1',
      0,
    );
    let injectWriteHeadFailure = false;
    let responseDestroyed = false;
    server.prependListener('request', (request, response) => {
      if (injectWriteHeadFailure || request.url !== '/livez') return;
      injectWriteHeadFailure = true;
      const destroy = response.destroy.bind(response);
      response.destroy = (...args) => {
        responseDestroyed = true;
        return destroy(...args);
      };
      response.writeHead = () => {
        throw new Error('writeHead failed');
      };
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        await fetch(`${base}/livez`, { signal: controller.signal });
      } catch {
        // Destroyed responses often reset the connection before a status arrives.
      } finally {
        clearTimeout(timeout);
      }
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(responseDestroyed, true);
      assert.equal(rejections.length, 0);
    } finally {
      server.close();
    }
  } finally {
    process.off('unhandledRejection', onRejection);
  }
});

test('health request-task failure does not surface as an unhandled rejection', async () => {
  const rejections = [];
  const onRejection = (reason) => {
    rejections.push(reason);
  };
  process.on('unhandledRejection', onRejection);
  try {
    const server = await listenHealth(
      {
        live: () => true,
        started: () => true,
        ready: async () => {
          throw new Error('probe failed');
        },
      },
      '127.0.0.1',
      0,
    );
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      assert.equal((await fetch(`${base}/readyz`)).status, 503);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(rejections.length, 0);
    } finally {
      server.close();
    }
  } finally {
    process.off('unhandledRejection', onRejection);
  }
});

test('health endpoints follow the probes', async () => {
  const server = await listenHealth(
    {
      live: () => true,
      started: () => false,
      ready: () => Promise.reject(new Error('down')),
    },
    '127.0.0.1',
    0,
  );
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const status = async (path) => (await fetch(base + path)).status;
    assert.equal(await status('/livez'), 200);
    assert.equal(await status('/startupz'), 503);
    assert.equal(await status('/readyz'), 503);
    assert.equal(await status('/other'), 404);
  } finally {
    server.close();
  }
});

test('live routes parse without STORY_LIVE_AUTHORIZATION', () => {
  const live = {
    ...valid,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  };
  delete live.MODELS_SCRIPT_MODULE;
  const config = readWorkerConfig(live);
  assert.equal(config.authority.live?.liveAuthority, undefined);
  assert.equal(typeof config.authority.live?.funding, 'function');
});

test('invalid STORY_LIVE_AUTHORIZATION is refused without provider calls', () => {
  const live = {
    ...valid,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
    STORY_LIVE_AUTHORIZATION: 'not-json',
  };
  delete live.MODELS_SCRIPT_MODULE;
  assert.throws(() => readWorkerConfig(live), /STORY_LIVE_AUTHORIZATION/);
});

test('synthetic funding remains test-only and parses with scripted routes', () => {
  const funded = {
    ...valid,
    ...database,
    STORY_SYNTHETIC_FUNDING: 'enabled',
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: '22222222-2222-4222-8222-222222222222',
  };
  assert.equal(
    typeof readWorkerConfig(funded).authority.scripted?.funding,
    'function',
  );
  assert.match(
    refusal({ ...funded, OFFSCREEN_DEPLOYMENT: 'staging' }),
    /Invalid Worker configuration/,
  );
});

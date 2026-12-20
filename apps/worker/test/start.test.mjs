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
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxOutputTokensPerStep: 8192,
  capMicrousd: { opening: '1', continuation: '1' },
};
const scriptedWriterRoute = {
  supplier: 'scripted',
  providerId: 'p',
  modelId: 'm',
  endpoint: 'https://provider.invalid/v1/chat/completions',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxOutputTokensPerStep: 65536,
  capMicrousd: { opening: '1', continuation: '1' },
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
  STARTER_CONTENT_DIR: '../../content/starter',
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

test('WRK-1 WRK-2: an empty environment is refused by setting names', () => {
  assert.match(refusal({}), /^Invalid Worker configuration: WORKER_ROLE, /);
});

test('WRK-50: scripted routes are refused outside the development deployment', () => {
  for (const deployment of ['production', 'staging'])
    assert.match(
      refusal({
        ...valid,
        OFFSCREEN_DEPLOYMENT: deployment,
        WORKFLOW_BUNDLE_PATH: 'b.js',
      }),
      /WRITER_ROUTES/,
    );
  const unset = { ...valid };
  delete unset.OFFSCREEN_DEPLOYMENT;
  assert.match(refusal(unset), /OFFSCREEN_DEPLOYMENT|WRITER_ROUTES/);
});

test('WRK-20 WRK-43: a drain deadline not above the step deadline is refused', () => {
  assert.equal(
    refusal({ ...valid, WORKER_SHUTDOWN_GRACE_MS: '300000' }),
    invalid('WORKER_SHUTDOWN_GRACE_MS'),
  );
});

test('WRK-52 WRK-53: preview and inspection are refused outside their bounds', () => {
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

test('WRK-51: writer routes and provider credentials have no default', () => {
  const env = { ...valid };
  delete env.WRITER_ROUTES;
  assert.match(refusal(env), /WRITER_ROUTES/);
  const liveOnly = {
    ...valid,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  };
  delete liveOnly.MODELS_SCRIPT_MODULE;
  assert.equal(
    readWorkerConfig({ ...liveOnly, ...database }).writerRoutes.live?.modelId,
    liveWriterRoute.modelId,
  );
  const missingKey = {
    ...valid,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
  };
  delete missingKey.MODELS_SCRIPT_MODULE;
  assert.throws(() => readWorkerConfig(missingKey), /MODELS_API_KEY/);
});

test('WRK-50 WRK-51: live and scripted routes are accepted together', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
  writeFileSync(
    script,
    'export const script = () => new Response();\nexport const generation = () => new Response();\n',
  );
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
  assert.equal(config.writerRoutes.live?.modelId, liveWriterRoute.modelId);
  assert.equal(
    config.writerRoutes.scripted?.modelId,
    scriptedWriterRoute.modelId,
  );
});

test('WRK-2 WRK-50: the role names a missing database or script setting', () => {
  assert.equal(
    refusal(valid),
    'Invalid database configuration: DATABASE_URL\n',
  );
  assert.equal(
    refusal({ ...valid, ...database }),
    invalid('MODELS_SCRIPT_MODULE'),
  );
});

test('WRK-25: a complete configuration composes the role and fails when Temporal is unreachable', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
  writeFileSync(
    script,
    'export const script = () => new Response();\nexport const generation = () => new Response();\n',
  );
  assert.equal(
    refusal({ ...valid, ...database, MODELS_SCRIPT_MODULE: script }),
    '',
  );
});

test('SP-203: a route naming a supplier other than its transport bills through refuses to start', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
  writeFileSync(
    script,
    'export const script = () => new Response();\nexport const generation = () => new Response();\n',
  );
  assert.equal(
    refusal({
      ...valid,
      ...database,
      MODELS_SCRIPT_MODULE: script,
      WRITER_ROUTES: JSON.stringify({
        scripted: { ...scriptedWriterRoute, supplier: 'openrouter' },
      }),
    }),
    'Invalid Worker configuration: WRITER_ROUTES (the scripted route names supplier openrouter, which its transport does not bill through)\n',
  );
});

test('WRK-33: a telemetry setting is refused before the host loads', () => {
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

test('WRK-32: a failed health response ends without an unhandled rejection', async () => {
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
      1_000,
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

test('WRK-29 WRK-32: a failing readiness check answers 503 without an unhandled rejection', async () => {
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
      1_000,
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

test('WRK-27 WRK-29: the health paths follow their probes and other paths are 404', async () => {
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

test('WRK-51: a live route with its key is accepted with its route', () => {
  const live = {
    ...valid,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  };
  delete live.MODELS_SCRIPT_MODULE;
  const config = readWorkerConfig(live);
  assert.equal(config.writerRoutes.live?.modelId, liveWriterRoute.modelId);
  assert.equal(config.writerRoutes.live?.capMicrousd.opening, '1');
});

test('WRK-1: a role that is not compiled in is refused', () => {
  assert.equal(
    refusal({ ...valid, WORKER_ROLE: 'secret-canary' }),
    invalid('WORKER_ROLE'),
  );
});

test('WRK-43: caps outside their range are refused', () => {
  for (const [name, value] of [
    ['WORKER_ACTIVITY_SLOTS', '0'],
    ['WORKER_ACTIVITY_SLOTS', '501'],
    ['WORKER_WORKFLOW_SLOTS', '1'],
    ['WORKER_WORKFLOW_SLOTS', 'many'],
  ])
    assert.equal(refusal({ ...valid, [name]: value }), invalid(name));
});

test('WRK-45: a process without a declared build is refused', () => {
  for (const name of ['WORKER_BUILD_ID', 'WORKER_DEPLOYMENT_NAME']) {
    const env = Object.fromEntries(
      Object.entries(valid).filter(([key]) => key !== name),
    );
    assert.equal(refusal(env), invalid(name));
  }
});

test('WRK-48: staging and production without a prebuilt bundle are refused', () => {
  for (const deployment of ['production', 'staging']) {
    const env = {
      ...valid,
      OFFSCREEN_DEPLOYMENT: deployment,
      WRITER_ROUTES: WRITER_ROUTES_LIVE,
      MODELS_API_KEY: 'k',
    };
    delete env.MODELS_SCRIPT_MODULE;
    assert.equal(refusal(env), invalid('WORKFLOW_BUNDLE_PATH'));
  }
});

test('WRK-43: shutdown and readiness time bounds outside their range are refused', () => {
  for (const [name, value] of [
    ['WORKER_SHUTDOWN_CANCEL_MS', '999'],
    ['WORKER_SHUTDOWN_CANCEL_MS', '600001'],
    ['HEALTH_READY_TIMEOUT_MS', '99'],
    ['HEALTH_READY_TIMEOUT_MS', 'soon'],
  ])
    assert.equal(refusal({ ...valid, [name]: value }), invalid(name));
});

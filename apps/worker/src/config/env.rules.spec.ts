import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  database,
  env,
  liveEnv,
  liveWriterRoute,
  scriptedWriterRoute,
  WRITER_ROUTES_LIVE,
  without,
} from '../../test/fixtures/env.js';
import { ConfigurationError } from './env.errors.js';
import { readWorkerConfig } from './env.rules.js';

/** The whole refusal: it names settings and so can hold no value. */
const refusal = (given: Record<string, string>): string => {
  try {
    readWorkerConfig(given);
  } catch (error) {
    assert.ok(error instanceof ConfigurationError);
    return error.message;
  }
  return assert.fail('accepted');
};
const invalid = (names: string) => `Invalid Worker configuration: ${names}`;

const redis = (user: string) => `redis://${user}:secret-canary@127.0.0.1:1`;

const periods = (history: string, payload: string) => ({
  TEMPORAL_HISTORY_RETENTION: history,
  TEMPORAL_PAYLOAD_EXPIRY: payload,
});

/** A release deployment over its live route, with periods inside the bound. */
const release = (deployment: 'production' | 'staging') => ({
  ...liveEnv,
  OFFSCREEN_DEPLOYMENT: deployment,
  WORKFLOW_BUNDLE_PATH: 'b.js',
  ...periods('3d', '5d'),
});

test('WRK-2: an empty environment is refused by setting names, each named once', () => {
  const message = refusal({});
  assert.match(message, /^Invalid Worker configuration: WORKER_ROLE, /);
  const names = message.replace(invalid(''), '').split(', ');
  assert.ok(names.includes('TEMPORAL_ADDRESS'));
  assert.equal(new Set(names).size, names.length);
});

test('WRK-1 WRK-2: a role that is not compiled in is refused', () => {
  assert.equal(
    refusal({ ...env, WORKER_ROLE: 'secret-canary' }),
    invalid('WORKER_ROLE'),
  );
});

test('WRK-50: scripted routes are refused outside the development deployment', () => {
  for (const deployment of ['production', 'staging'] as const) {
    assert.equal(
      refusal({
        ...env,
        OFFSCREEN_DEPLOYMENT: deployment,
        WORKFLOW_BUNDLE_PATH: 'b.js',
        ...periods('3d', '5d'),
      }),
      invalid('WRITER_ROUTES, OFFSCREEN_DEPLOYMENT'),
    );
  }
  assert.equal(
    refusal(without(env, 'OFFSCREEN_DEPLOYMENT')),
    invalid('WRITER_ROUTES, OFFSCREEN_DEPLOYMENT'),
  );
});

test('WRK-50: a scripted route without a script module is refused', () => {
  assert.equal(
    refusal(without(env, 'MODELS_SCRIPT_MODULE')),
    invalid('MODELS_SCRIPT_MODULE'),
  );
});

test('WRK-52: a preview channel is refused outside the development deployment', () => {
  for (const deployment of ['production', 'staging'] as const) {
    assert.equal(
      refusal({
        ...release(deployment),
        PREVIEW_REDIS_URL: redis('preview'),
      }),
      invalid('PREVIEW_REDIS_URL'),
    );
  }
});

test("WRK-52: a preview channel on the cache's Redis user is refused", () => {
  assert.equal(
    refusal({
      ...env,
      REDIS_URL: redis('cache'),
      PREVIEW_REDIS_URL: redis('cache'),
    }),
    invalid('PREVIEW_REDIS_URL'),
  );
  // Redis's default user is refused as a preview user, with no cache URL to share it with.
  assert.equal(
    refusal({ ...env, PREVIEW_REDIS_URL: redis('default') }),
    invalid('PREVIEW_REDIS_URL'),
  );
});

test('WRK-52: a preview channel with a user of its own is accepted in development', () => {
  const config = readWorkerConfig({
    ...env,
    REDIS_URL: redis('cache'),
    PREVIEW_REDIS_URL: redis('preview'),
  });
  assert.equal(config.PREVIEW_REDIS_URL, redis('preview'));
});

test('WRK-53: development inspectors are accepted only in the development deployment', () => {
  const inspectors = '00000000-0000-4000-8000-000000000001';
  for (const deployment of ['production', 'staging'] as const) {
    assert.equal(
      refusal({ ...release(deployment), DEV_INSPECTORS: inspectors }),
      invalid('DEV_INSPECTORS'),
    );
  }
  // Unset is refused too, beside the other settings an unset deployment refuses.
  assert.match(
    refusal(
      without({ ...env, DEV_INSPECTORS: inspectors }, 'OFFSCREEN_DEPLOYMENT'),
    ),
    /DEV_INSPECTORS/,
  );
  assert.deepEqual(
    readWorkerConfig({ ...env, DEV_INSPECTORS: inspectors }).DEV_INSPECTORS,
    [inspectors],
  );
});

test('WRK-48: staging and production without a prebuilt bundle are refused', () => {
  for (const deployment of ['production', 'staging'] as const) {
    assert.equal(
      refusal(without(release(deployment), 'WORKFLOW_BUNDLE_PATH')),
      invalid('WORKFLOW_BUNDLE_PATH'),
    );
    assert.equal(
      readWorkerConfig(release(deployment)).WORKFLOW_BUNDLE_PATH,
      'b.js',
    );
  }
  assert.equal(readWorkerConfig(env).WORKFLOW_BUNDLE_PATH, undefined);
});

test('WRK-51: writer routes and provider credentials have no default', () => {
  assert.equal(
    refusal(without(env, 'WRITER_ROUTES')),
    invalid('WRITER_ROUTES'),
  );
  assert.equal(
    readWorkerConfig({ ...liveEnv, ...database }).writerRoutes.live?.modelId,
    liveWriterRoute.modelId,
  );
  assert.equal(
    refusal(without({ ...liveEnv, ...database }, 'MODELS_API_KEY')),
    invalid('MODELS_API_KEY'),
  );
});

test('WRK-51: a live route with its key is accepted with its route', () => {
  const config = readWorkerConfig({
    ...env,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  });
  assert.equal(config.writerRoutes.live?.modelId, liveWriterRoute.modelId);
  assert.equal(config.writerRoutes.live.capMicrousd.opening, '1');
});

test('WRK-50 WRK-51: live and scripted routes are accepted together', () => {
  const config = readWorkerConfig({
    ...env,
    ...database,
    WRITER_ROUTES: JSON.stringify({
      live: liveWriterRoute,
      scripted: scriptedWriterRoute,
    }),
    MODELS_API_KEY: 'k',
  });
  assert.equal(config.writerRoutes.live?.modelId, liveWriterRoute.modelId);
  assert.equal(
    config.writerRoutes.scripted?.modelId,
    scriptedWriterRoute.modelId,
  );
});

test('WRK-43: caps outside their range are refused', () => {
  for (const [name, value] of [
    ['WORKER_ACTIVITY_SLOTS', '0'],
    ['WORKER_ACTIVITY_SLOTS', '501'],
    ['WORKER_WORKFLOW_SLOTS', '1'],
    ['WORKER_WORKFLOW_SLOTS', 'many'],
  ] as const) {
    assert.equal(refusal({ ...env, [name]: value }), invalid(name));
  }
});

test('WRK-43: shutdown and readiness time bounds outside their range are refused', () => {
  for (const [name, value] of [
    ['WORKER_SHUTDOWN_CANCEL_MS', '999'],
    ['WORKER_SHUTDOWN_CANCEL_MS', '600001'],
    ['HEALTH_READY_TIMEOUT_MS', '99'],
    ['HEALTH_READY_TIMEOUT_MS', 'soon'],
  ] as const) {
    assert.equal(refusal({ ...env, [name]: value }), invalid(name));
  }
});

test('WRK-45: a process without a declared build is refused', () => {
  for (const name of ['WORKER_BUILD_ID', 'WORKER_DEPLOYMENT_NAME']) {
    assert.equal(refusal(without(env, name)), invalid(name));
  }
});

test('WRK-2: object storage settings are read, and a missing one is refused by name', () => {
  assert.equal(readWorkerConfig(env).objectStorage.bucket, 'bucket');
  assert.match(
    refusal(without(env, 'OBJECT_STORAGE_BUCKET')),
    /^Invalid Worker configuration: .*OBJECT_STORAGE_BUCKET/,
  );
});

test.each([
  {
    missing: ['TEMPORAL_HISTORY_RETENTION', 'TEMPORAL_PAYLOAD_EXPIRY'],
    deployment: 'production' as const,
  },
  {
    missing: ['TEMPORAL_HISTORY_RETENTION'],
    deployment: 'staging' as const,
  },
  { missing: ['TEMPORAL_PAYLOAD_EXPIRY'], deployment: 'staging' as const },
])(
  'WRK-67 a $deployment Worker that is not told $missing is refused',
  ({ missing, deployment }) => {
    const given = without(release(deployment), ...missing);

    const message = refusal(given);

    assert.equal(message, invalid(missing.join(', ')));
  },
);

test('WRK-67 a release is accepted with its periods, read in seconds', () => {
  const given = { ...release('production'), ...periods('72h', '7200m') };

  const config = readWorkerConfig(given);

  assert.equal(config.TEMPORAL_HISTORY_RETENTION, 259_200);
  assert.equal(config.TEMPORAL_PAYLOAD_EXPIRY, 432_000);
});

test('WRK-67 development goes on without the periods', () => {
  const config = readWorkerConfig(env);

  assert.equal(config.TEMPORAL_HISTORY_RETENTION, undefined);
  assert.equal(config.TEMPORAL_PAYLOAD_EXPIRY, undefined);
});

test.each([
  { value: '3' },
  { value: '3w' },
  { value: '3 d' },
  { value: '1.5d' },
  { value: '0d' },
  { value: '-1d' },
  { value: 'd' },
  { value: '' },
])('WRK-67 a period written as "$value" is refused', ({ value }) => {
  const given = {
    ...release('staging'),
    TEMPORAL_HISTORY_RETENTION: value,
  };

  const message = refusal(given);

  assert.equal(message, invalid('TEMPORAL_HISTORY_RETENTION'));
});

// 7 days are the longer period, 20 minutes for the longest execution, an illustration's, and one
// day for the deletion.
test.each([
  { history: '1d', payload: '517200s' },
  { history: '3d', payload: '5d' },
])(
  'WRK-68 an expiry of $payload is inside the bound of 7 days',
  ({ history, payload }) => {
    const given = { ...release('staging'), ...periods(history, payload) };

    const config = readWorkerConfig(given);

    assert.ok(config.TEMPORAL_PAYLOAD_EXPIRY);
  },
);

test.each([
  { history: '1d', payload: '517201s' },
  { history: '1d', payload: '144h' },
  { history: '6d', payload: '5d' },
])(
  'WRK-68 a history of $history with an expiry of $payload passes the bound and is refused',
  ({ history, payload }) => {
    const given = { ...release('staging'), ...periods(history, payload) };

    const message = refusal(given);

    assert.equal(
      message,
      invalid('TEMPORAL_HISTORY_RETENTION, TEMPORAL_PAYLOAD_EXPIRY'),
    );
  },
);

// An execution takes 20 minutes at most, and its history of one day follows.
test('WRK-69 an expiry later than the run and its history is accepted', () => {
  const given = { ...release('staging'), ...periods('1d', '87601s') };

  const config = readWorkerConfig(given);

  assert.equal(config.TEMPORAL_PAYLOAD_EXPIRY, 87_601);
});

test.each([{ payload: '87600s' }, { payload: '87599s' }])(
  'WRK-69 an expiry of $payload, not later than the run and its history, is refused',
  ({ payload }) => {
    const given = { ...release('production'), ...periods('1d', payload) };

    const message = refusal(given);

    assert.equal(
      message,
      invalid('TEMPORAL_HISTORY_RETENTION, TEMPORAL_PAYLOAD_EXPIRY'),
    );
  },
);

// 5.5 minutes, the longest try of a step: that of a model call (SP-258).
test('SP-259 WRK-71 a drain deadline not above the longest try of a step is refused', () => {
  const given = { ...env, WORKER_SHUTDOWN_GRACE_MS: '330000' };

  const message = refusal(given);

  assert.equal(message, invalid('WORKER_SHUTDOWN_GRACE_MS'));
});

test('SP-259 WRK-71 a drain deadline above the longest try of a step is accepted', () => {
  const given = {
    ...env,
    ...database,
    WORKER_SHUTDOWN_GRACE_MS: '330001',
  };

  const config = readWorkerConfig(given);

  assert.equal(config.WORKER_SHUTDOWN_GRACE_MS, 330_001);
});

test.todo('WRK-105 a process is asked only for the settings of its role');

test.todo('WRK-81 a process without a named deployment is refused');

test('WRK-51 MOD-187 a writer route whose address holds a password is refused by name, without the address or the password', () => {
  const endpoint =
    'https://user:secret-canary@address-canary.invalid/v1/chat/completions';
  assert.equal(
    refusal({
      ...env,
      WRITER_ROUTES: JSON.stringify({
        scripted: { ...scriptedWriterRoute, endpoint },
      }),
    }),
    invalid('WRITER_ROUTES'),
  );
});

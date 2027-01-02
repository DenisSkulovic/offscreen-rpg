import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import {
  billingEnv,
  database,
  env,
  liveEnv,
  liveWriterRoute,
  scriptedWriterRoute,
  WRITER_ROUTES_LIVE,
  without,
} from '../../test/fixtures/env.js';
import { ConfigurationError } from './env.errors.js';
import {
  readCostChoreSettings,
  readPictureChoreSettings,
  readWorkerConfig,
  refuseTogether,
} from './env.rules.js';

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

/** The settings of the one role that `given` chooses. */
const settingsOf = (given: Record<string, string>) => {
  const [role, ...others] = readWorkerConfig(given).roles;
  assert.ok(role?.name === 'story-play');
  assert.deepEqual(others, []);
  return role.settings;
};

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

test('WRK-1 WRK-2 WRK-105: an empty environment is refused for the roles alone: no role is chosen to ask for', () => {
  assert.equal(refusal({}), invalid('WORKER_ROLES'));
});

test('WRK-1 WRK-2: a role that is not compiled in, or one given twice, is refused', () => {
  for (const roles of [
    'secret-canary',
    'story-play,secret-canary',
    'story-play,story-play',
    '',
  ]) {
    assert.equal(
      refusal({ ...env, WORKER_ROLES: roles }),
      invalid('WORKER_ROLES'),
      roles,
    );
  }
});

test('WRK-1: the compiled roles are chosen by name or all together', () => {
  for (const [given, names] of [
    ['story-play', ['story-play']],
    ['billing', ['billing']],
    ['billing,story-play', ['story-play', 'billing']],
    ['all', ['story-play', 'billing']],
  ] as const) {
    const config = readWorkerConfig({
      ...env,
      ...billingEnv,
      WORKER_ROLES: given,
    });
    assert.deepEqual(
      config.roles.map(({ name }) => name),
      names,
    );
  }
});

test('WRK-2: the settings of a role that is chosen are refused with the host’s, each once', () => {
  const given = without(env, 'TEMPORAL_ADDRESS');
  assert.equal(
    refusal({ ...given, HEALTH_PORT: 'x' }),
    invalid('HEALTH_PORT, TEMPORAL_ADDRESS'),
  );
});

test('WRK-2 WRK-100: one refusal names what every role refuses, each setting once', () => {
  const first = z.object({ SHARED: z.string(), FIRST: z.string() });
  const second = z.object({ SHARED: z.string(), SECOND: z.string() });
  assert.throws(
    () => {
      refuseTogether({ FIRST: 'set' }, [first, second]);
    },
    new ConfigurationError(invalid('SHARED, SECOND')),
  );
  refuseTogether({ SHARED: 'a', FIRST: 'b', SECOND: 'c' }, [first, second]);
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
  const config = settingsOf({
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
    settingsOf({ ...env, DEV_INSPECTORS: inspectors }).DEV_INSPECTORS,
    [inspectors],
  );
});

test('WRK-48: staging and production without a prebuilt bundle are refused', () => {
  for (const deployment of ['production', 'staging'] as const) {
    assert.equal(
      refusal(without(release(deployment), 'WORKFLOW_BUNDLE_PATH')),
      invalid('WORKFLOW_BUNDLE_PATH'),
    );
    assert.equal(settingsOf(release(deployment)).WORKFLOW_BUNDLE_PATH, 'b.js');
  }
  assert.equal(settingsOf(env).WORKFLOW_BUNDLE_PATH, undefined);
});

test('WRK-51: writer routes and provider credentials have no default', () => {
  assert.equal(
    refusal(without(env, 'WRITER_ROUTES')),
    invalid('WRITER_ROUTES'),
  );
  assert.equal(
    settingsOf({ ...liveEnv, ...database }).writerRoutes.live?.modelId,
    liveWriterRoute.modelId,
  );
  assert.equal(
    refusal(without({ ...liveEnv, ...database }, 'MODELS_API_KEY')),
    invalid('MODELS_API_KEY'),
  );
});

test('WRK-51: a live route with its key is accepted with its route', () => {
  const config = settingsOf({
    ...env,
    ...database,
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  });
  assert.equal(config.writerRoutes.live?.modelId, liveWriterRoute.modelId);
  assert.equal(config.writerRoutes.live.reasoning, 'off');
  assert.equal(config.writerRoutes.live.capMicrousd.opening, '1');
});

test('WRK-50 WRK-51: live and scripted routes are accepted together', () => {
  const config = settingsOf({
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
  assert.equal(settingsOf(env).objectStorage.bucket, 'bucket');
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

  const config = settingsOf(given);

  assert.equal(config.TEMPORAL_HISTORY_RETENTION, 259_200);
  assert.equal(config.TEMPORAL_PAYLOAD_EXPIRY, 432_000);
});

test('WRK-67 development goes on without the periods', () => {
  const config = settingsOf(env);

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

    const config = settingsOf(given);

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

  const config = settingsOf(given);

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

  const config = settingsOf(given);

  assert.equal(config.WORKER_SHUTDOWN_GRACE_MS, 330_001);
});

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

const costs = (from: Record<string, string>) =>
  Object.fromEntries(
    ['WRITER_ROUTES', 'MODELS_API_KEY', 'MODELS_SCRIPT_MODULE'].flatMap(
      (name) => (from[name] === undefined ? [] : [[name, from[name]]]),
    ),
  );

test('WRK-99: the cost correction asks the writer routes, with the key or script that they need, and nothing else', () => {
  assert.equal(readCostChoreSettings(costs(liveEnv)).MODELS_API_KEY, 'k');
  assert.ok(readCostChoreSettings(costs(env)).writerRoutes.scripted);
  assert.throws(
    () => readCostChoreSettings(without(costs(liveEnv), 'MODELS_API_KEY')),
    { message: invalid('MODELS_API_KEY') },
  );
  assert.throws(() => readCostChoreSettings({}), {
    message: invalid('WRITER_ROUTES'),
  });
});

test('WRK-99: the picture clearing asks object storage and the deployment, and nothing else', () => {
  const { OFFSCREEN_DEPLOYMENT, OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_REGION } =
    env;
  const given = {
    OFFSCREEN_DEPLOYMENT,
    OBJECT_STORAGE_BUCKET,
    OBJECT_STORAGE_REGION,
  };
  assert.equal(
    readPictureChoreSettings(given).objectStorage.bucket,
    OBJECT_STORAGE_BUCKET,
  );
  assert.throws(() => readPictureChoreSettings({}), /OBJECT_STORAGE_BUCKET/);
  assert.throws(
    () => readPictureChoreSettings({ ...given, OFFSCREEN_DEPLOYMENT: 'other' }),
    { message: invalid('OFFSCREEN_DEPLOYMENT') },
  );
});

test('WRK-105 WRK-108: the billing role asks its own settings and no other’s', () => {
  const [role] = readWorkerConfig(billingEnv).roles;
  assert.ok(role?.name === 'billing');
  const { BILLING_WORKER_DRAIN_MS, BILLING_WORKER_PREFETCH, repair } =
    role.settings;
  assert.deepEqual(
    [BILLING_WORKER_DRAIN_MS, BILLING_WORKER_PREFETCH],
    [60_000, 5],
  );
  assert.equal(repair.secretKey, 'sk_test_secretcanary');
  assert.equal(repair.offer.stripePriceId, 'price_invented');
  assert.equal(
    refusal({ WORKER_ROLES: 'billing' }),
    invalid(
      'RABBITMQ_URL, DATABASE_URL, STRIPE_SECRET_KEY, STRIPE_MEMBERSHIP_PRICE_ID',
    ),
  );
});

test.each([
  { name: 'STRIPE_SECRET_KEY', value: 'sk_live_secretcanary' },
  { name: 'STRIPE_MEMBERSHIP_PRICE_ID', value: 'secret-canary' },
  { name: 'RABBITMQ_URL', value: 'http://secret-canary@127.0.0.1' },
  { name: 'RABBITMQ_URL', value: 'secret-canary' },
  { name: 'RABBITMQ_URL', value: 'amqp://127.0.0.1/secret-canary' },
  { name: 'RABBITMQ_URL', value: 'amqp://secret-canary@127.0.0.1/billing' },
  { name: 'RABBITMQ_URL', value: 'amqp://u:secret-canary@127.0.0.1' },
  { name: 'RABBITMQ_URL', value: 'amqp://u:secret-canary@127.0.0.1/' },
  { name: 'BILLING_WORKER_DRAIN_MS', value: '45000' },
  { name: 'BILLING_WORKER_DRAIN_MS', value: '3600001' },
  { name: 'BILLING_WORKER_PREFETCH', value: '0' },
  { name: 'BILLING_WORKER_PREFETCH', value: '51' },
])(
  'WRK-43 WRK-108 BIL-37: $name=$value is refused by name',
  ({ name, value }) => {
    assert.equal(refusal({ ...billingEnv, [name]: value }), invalid(name));
  },
);

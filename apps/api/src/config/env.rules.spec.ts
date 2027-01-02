import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedRoute,
  STORY_ENV,
} from '../../test/fixtures/host-story-env.js';
import {
  readConfig,
  readInspectionConfig,
  readPreviewSubscriberUrl,
  readStoryConfig,
} from './env.rules.js';

const DEVELOPMENT = { ...STORY_ENV, OFFSCREEN_DEPLOYMENT: 'development-poc' };

test('API-5 API-6 configuration rejects invalid ports without echoing supplied values', () => {
  for (const port of ['', '0', '-1', '65536', '3.5', 'secret-value']) {
    assert.throws(() => readConfig({ API_PORT: port }), {
      message: 'Invalid API configuration: API_PORT',
    });
  }
  const { host, port } = readConfig({});
  assert.deepEqual({ host, port }, { host: '127.0.0.1', port: 3001 });
  assert.equal(readConfig({ API_PORT: '4000' }).port, 4000);
});

test('API-5 API-6 an empty host or an unusable number of proxy hops is refused by name', () => {
  assert.throws(() => readConfig({ API_HOST: '' }), {
    message: 'Invalid API configuration: API_HOST',
  });
  for (const hops of ['', '-1', '5', '1.5', 'secret-value']) {
    assert.throws(() => readConfig({ API_TRUSTED_PROXY_HOPS: hops }), {
      message: 'Invalid API configuration: API_TRUSTED_PROXY_HOPS',
    });
  }
  assert.equal(readConfig({}).trustedProxyHops, 0);
  assert.equal(readConfig({ API_TRUSTED_PROXY_HOPS: '1' }).trustedProxyHops, 1);
});

test('API-5 API-6 a retired setting that is present refuses startup by name, without its value', () => {
  for (const name of [
    'OFFSCREEN_DOCUMENT_STORE',
    'OFFSCREEN_DOCUMENT_ROOT',
    'OFFSCREEN_DEFAULT_RULE_ROOT_HASH',
    'OFFSCREEN_DEFAULT_RULE_SOURCE',
  ]) {
    assert.throws(() => readConfig({ [name]: 'secret-canary' }), {
      message: `Invalid API configuration: ${name}: retired`,
    });
    // A blank variable is an absent one.
    assert.ok(readConfig({ [name]: ' ' }));
  }
});

test('API-29 REDIS_URL alone is a complete setting, and without it the process runs without Redis', () => {
  assert.equal(readConfig({}).redisUrl, undefined);
  const { redisUrl } = readConfig({ REDIS_URL: STORY_ENV.REDIS_URL });
  assert.equal(redisUrl, STORY_ENV.REDIS_URL);
});

test('API-75 a partial billing set or a live key refuses startup, naming settings only', () => {
  assert.equal(readConfig({}).billing, undefined);
  const full = {
    STRIPE_SECRET_KEY: 'sk_test_abc',
    STRIPE_WEBHOOK_SECRET: 'whsec_abc',
    STRIPE_MEMBERSHIP_PRICE_ID: 'price_abc',
    RABBITMQ_URL: 'amqp://api:secret@broker:5672/billing',
  };
  assert.equal(readConfig(full).billing?.offer.stripePriceId, 'price_abc');
  for (const env of [
    { STRIPE_SECRET_KEY: 'sk_test_abc' },
    { ...full, STRIPE_SECRET_KEY: 'sk_live_abc' },
  ]) {
    assert.throws(
      () => readConfig(env),
      (error: Error) =>
        /^Invalid API configuration: .*STRIPE_/.test(error.message) &&
        !error.message.includes('_abc'),
    );
  }
});

test('API-134 with billing the start needs the address of the broker, with user, password and virtual host', () => {
  const billing = {
    STRIPE_SECRET_KEY: 'sk_test_abc',
    STRIPE_WEBHOOK_SECRET: 'whsec_abc',
    STRIPE_MEMBERSHIP_PRICE_ID: 'price_abc',
  };
  for (const url of [
    'amqp://api:secret@broker:5672/billing',
    'amqps://api:secret@broker/billing',
  ]) {
    assert.equal(
      readConfig({ ...billing, RABBITMQ_URL: url }).billing?.brokerUrl,
      url,
    );
  }
  for (const url of [
    undefined,
    '',
    'secret-canary',
    'http://api:secret-canary@broker/billing',
    'amqp://broker/billing',
    'amqp://api:secret-canary@broker',
    'amqp://api:secret-canary@broker/',
  ]) {
    assert.throws(() => readConfig({ ...billing, RABBITMQ_URL: url }), {
      message: 'Invalid API configuration: RABBITMQ_URL',
    });
  }
  // Without billing it is not read.
  assert.equal(
    readConfig({ RABBITMQ_URL: 'secret-canary' }).billing,
    undefined,
  );
});

test('API-6 API-7 story configuration is absent or complete and reports names only', () => {
  assert.equal(readStoryConfig({}), undefined);
  for (const payloadCodecKeys of ['{"secret-canary', 'secret-canary']) {
    assert.throws(
      () =>
        readStoryConfig({
          STARTER_CONTENT_DIR: '/srv/starter',
          PAYLOAD_CODEC_KEYS: payloadCodecKeys,
        }),
      (error: Error) =>
        error.message.includes('Invalid API configuration') &&
        !error.message.includes('secret-canary'),
    );
  }
});

test('API-7 a complete story set is read, with the payload keys and the object storage of their owners', () => {
  const config = readStoryConfig(DEVELOPMENT);
  assert.equal(config?.starterContentDir, '/srv/starter');
  const { payloadKeys, ...temporal } = config.temporal;
  assert.deepEqual(temporal, {
    address: '127.0.0.1:7233',
    namespace: 'default',
    taskQueue: 'story',
  });
  assert.ok(payloadKeys);
  assert.equal(
    config.writerRoutes.scripted?.endpoint,
    'https://models.e2e.invalid/v1/chat/completions',
  );
  assert.equal(config.objectStorage.bucket, 'bucket');
});

test('API-86 the memory of built-in storytellers is on unless it is switched off, and nothing else is accepted', () => {
  const read = (value?: string) =>
    readStoryConfig({ ...DEVELOPMENT, STORYTELLER_REVISION_CACHE: value })
      ?.cacheBuiltinStorytellers;
  assert.deepEqual([read(), read('on'), read('off')], [true, true, false]);
  for (const value of ['', 'false', 'OFF']) {
    assert.throws(() => read(value), {
      message: 'Invalid API configuration: STORYTELLER_REVISION_CACHE',
    });
  }
});

test('API-141 the streams of one process are a whole number from 1 to 100000; unset leaves it to Story Play', () => {
  const read = (value?: string) =>
    readStoryConfig({
      ...DEVELOPMENT,
      API_STORY_STREAMS_PER_PROCESS: value,
    })?.streamsPerProcess;
  assert.deepEqual(
    [read(), read('1'), read('100000')],
    [undefined, 1, 100_000],
  );
  for (const value of [
    '',
    '0',
    '-1',
    '2.5',
    '1e3',
    'many',
    '100001',
    '9'.repeat(400),
  ]) {
    assert.throws(() => read(value), {
      message: 'Invalid API configuration: API_STORY_STREAMS_PER_PROCESS',
    });
  }
});

test('API-7 SP-122 a scripted writer route is accepted only in the development deployment', () => {
  assert.ok(readStoryConfig(DEVELOPMENT));
  for (const deployment of [undefined, 'staging', 'production']) {
    assert.throws(
      () =>
        readStoryConfig({
          ...STORY_ENV,
          OFFSCREEN_DEPLOYMENT: deployment,
        }),
      /Invalid API configuration: WRITER_ROUTES, OFFSCREEN_DEPLOYMENT/,
    );
  }
});

test('API-6 API-7 writer routes that are not JSON, or point elsewhere than chat completions, are refused by name', () => {
  const elsewhere = {
    ...scriptedRoute,
    endpoint: 'https://models.e2e.invalid/v1/secret-canary',
  };
  for (const routes of [
    '{"secret-canary',
    JSON.stringify({ scripted: elsewhere }),
    JSON.stringify({ live: elsewhere }),
  ]) {
    assert.throws(
      () => readStoryConfig({ ...DEVELOPMENT, WRITER_ROUTES: routes }),
      (error: Error) =>
        error.message.startsWith('Invalid API configuration: WRITER_ROUTES') &&
        !error.message.includes('secret-canary'),
    );
  }
});

test('API-6 MOD-142 a writer route whose address is not HTTP or HTTPS is refused by name', () => {
  const endpoint = 'ftp://secret-canary.invalid/v1/chat/completions';
  assert.throws(
    () =>
      readStoryConfig({
        ...DEVELOPMENT,
        WRITER_ROUTES: JSON.stringify({
          scripted: { ...scriptedRoute, endpoint },
        }),
      }),
    (error: Error) =>
      error.message.startsWith('Invalid API configuration: WRITER_ROUTES') &&
      !error.message.includes('secret-canary'),
  );
});

test('API-6 MOD-187 a writer route whose address holds a password is refused by name, without the address or the password', () => {
  const endpoint =
    'https://user:secret-canary@address-canary.invalid/v1/chat/completions';
  assert.throws(
    () =>
      readStoryConfig({
        ...DEVELOPMENT,
        WRITER_ROUTES: JSON.stringify({
          scripted: { ...scriptedRoute, endpoint },
        }),
      }),
    (error: Error) =>
      error.message.startsWith('Invalid API configuration: WRITER_ROUTES') &&
      !error.message.includes('canary'),
  );
});

test('API-7 API-29 story settings without the process Redis refuse startup', () => {
  assert.throws(
    () => readStoryConfig({ ...DEVELOPMENT, REDIS_URL: undefined }),
    { message: 'Invalid API configuration: REDIS_URL' },
  );
});

test('API-6 API-7 an unusable object storage setting is refused by its name, not its value', () => {
  assert.throws(
    () =>
      readStoryConfig({
        ...DEVELOPMENT,
        OBJECT_STORAGE_ENDPOINT: 'secret-canary',
      }),
    (error: Error) =>
      error.message.startsWith('Invalid API configuration: ') &&
      error.message.includes('OBJECT_STORAGE_ENDPOINT') &&
      !error.message.includes('secret-canary'),
  );
});

test('API-3 API-5 development inspectors are refused outside development-poc, by name', () => {
  assert.deepEqual(
    readInspectionConfig({
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      DEV_INSPECTORS: 'user-1, user-2',
    }).DEV_INSPECTORS,
    ['user-1', 'user-2'],
  );
  assert.equal(readInspectionConfig({}).DEV_INSPECTORS, undefined);
  for (const deployment of [undefined, 'staging', 'production']) {
    assert.throws(
      () =>
        readInspectionConfig({
          OFFSCREEN_DEPLOYMENT: deployment,
          DEV_INSPECTORS: 'secret-canary',
        }),
      { message: 'Invalid API configuration: DEV_INSPECTORS' },
    );
  }
});

test('API-3 API-5 the preview subscriber is a separate user of development-poc only', () => {
  const env = {
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    REDIS_URL: 'redis://hints:x@127.0.0.1:6379',
    PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://preview:x@127.0.0.1:6379',
  };
  assert.equal(readPreviewSubscriberUrl(env), env.PREVIEW_SUBSCRIBER_REDIS_URL);
  assert.equal(readPreviewSubscriberUrl({}), undefined);
  for (const patch of [
    { OFFSCREEN_DEPLOYMENT: undefined },
    { OFFSCREEN_DEPLOYMENT: 'production' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: env.REDIS_URL },
    { PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://127.0.0.1:6379' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: '' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: 'not-a-url' },
  ]) {
    assert.throws(() => readPreviewSubscriberUrl({ ...env, ...patch }), {
      message: 'Invalid API configuration: PREVIEW_SUBSCRIBER_REDIS_URL',
    });
  }
});

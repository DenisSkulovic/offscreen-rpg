import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  hasStorySettings,
  parseEnv,
  refuseRetiredEnvVars,
  requireStoryRedis,
} from './env-check.rules.js';
import { apiEnvSchema } from './env.schema.js';

test('API-5 API-6 every retired setting that is present is refused by name, without its value', () => {
  assert.throws(
    () => {
      refuseRetiredEnvVars({
        OFFSCREEN_DOCUMENT_STORE: 'SECRET-CANARY',
        OFFSCREEN_DOCUMENT_ROOT: 'SECRET-CANARY',
        OFFSCREEN_DEFAULT_RULE_SOURCE: ' ',
      });
    },
    {
      message:
        'Invalid API configuration: OFFSCREEN_DOCUMENT_STORE, OFFSCREEN_DOCUMENT_ROOT: retired',
    },
  );
});

test('API-6 settings that do not fit their shape are all named, without their values', () => {
  assert.throws(
    () =>
      parseEnv(apiEnvSchema, {
        API_PORT: 'SECRET-CANARY',
        API_TRUSTED_PROXY_HOPS: 'SECRET-CANARY',
      }),
    {
      message: 'Invalid API configuration: API_PORT, API_TRUSTED_PROXY_HOPS',
    },
  );
});

test('API-5 one story setting is enough to need them all, and a blank one is none', () => {
  assert.equal(hasStorySettings({ TEMPORAL_ADDRESS: '127.0.0.1:1' }), true);
  assert.equal(hasStorySettings({ TEMPORAL_ADDRESS: ' ' }), false);
});

test('API-6 story settings without Redis are refused by its name', () => {
  assert.throws(
    () => {
      requireStoryRedis({});
    },
    { message: 'Invalid API configuration: REDIS_URL' },
  );
});

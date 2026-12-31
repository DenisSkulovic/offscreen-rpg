import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  env,
  liveWriterRoute,
  scriptedWriterRoute,
  WRITER_ROUTES_LIVE,
  without,
} from '../../test/fixtures/env.js';
import { hostSchema, storyPlaySchema as schema } from './env.schema.js';

/** The settings the shape refuses, by name. */
const refused = (given: Record<string, string>) => {
  const parsed = schema.safeParse(given);
  return parsed.success
    ? []
    : [...new Set(parsed.error.issues.map((issue) => issue.path[0]))];
};

const parsed = (given: Record<string, string>) => schema.parse(given);

test('WRK-1: the compiled roles are story-play and billing, and there is no default role', () => {
  assert.deepEqual(hostSchema.parse(env).WORKER_ROLES, ['story-play']);
  assert.deepEqual(hostSchema.parse({ WORKER_ROLES: 'all' }).WORKER_ROLES, [
    'story-play',
    'billing',
  ]);
  for (const value of ['', 'other', 'Story-Play', 'secret-canary', undefined]) {
    const result = hostSchema.safeParse({ WORKER_ROLES: value });
    assert.deepEqual(
      result.error?.issues.map((issue) => issue.path[0]),
      ['WORKER_ROLES'],
    );
  }
});

test('WRK-2 WRK-45 WRK-46: the source and build settings are required and not empty', () => {
  for (const name of [
    'TEMPORAL_ADDRESS',
    'TEMPORAL_NAMESPACE',
    'TEMPORAL_TASK_QUEUE',
    'WORKER_DEPLOYMENT_NAME',
    'WORKER_BUILD_ID',
  ]) {
    assert.deepEqual(refused(without(env, name)), [name]);
    assert.deepEqual(refused({ ...env, [name]: '' }), [name]);
  }
});

test('WRK-2: a setting that may be left out is refused when empty', () => {
  for (const name of [
    'WORKFLOW_BUNDLE_PATH',
    'MODELS_API_KEY',
    'MODELS_SCRIPT_MODULE',
    'HEALTH_HOST',
    'REDIS_URL',
    'PREVIEW_REDIS_URL',
  ]) {
    assert.deepEqual(refused({ ...env, [name]: '' }), [name]);
  }
});

test('WRK-66: the memory of built-in storytellers is on unless it is switched off, and nothing else is accepted', () => {
  const name = 'STORYTELLER_REVISION_CACHE';
  assert.equal(parsed(env)[name], 'on');
  assert.equal(parsed({ ...env, [name]: 'off' })[name], 'off');
  for (const value of ['', 'false', 'OFF']) {
    assert.deepEqual(refused({ ...env, [name]: value }), [name]);
  }
});

const BOUNDS = [
  ['WORKER_ACTIVITY_SLOTS', 1, 500],
  ['WORKER_WORKFLOW_SLOTS', 2, 500],
  // Above the longest try of a step of an attempt, 5.5 minutes, up to one hour.
  ['WORKER_SHUTDOWN_GRACE_MS', 330_001, 3_600_000],
  ['WORKER_SHUTDOWN_CANCEL_MS', 1_000, 600_000],
  ['WORKER_SHUTDOWN_CLEANUP_MS', 1_000, 600_000],
  ['HEALTH_READY_TIMEOUT_MS', 100, 60_000],
  ['HEALTH_PORT', 0, 65_535],
] as const;

test('WRK-20 WRK-43: every cap, time bound and port is accepted at its two ends and refused beyond', () => {
  for (const [name, least, most] of BOUNDS) {
    for (const value of [least, most]) {
      assert.equal(parsed({ ...env, [name]: String(value) })[name], value);
    }
    for (const value of [least - 1, most + 1]) {
      assert.deepEqual(refused({ ...env, [name]: String(value) }), [name]);
    }
  }
});

test('WRK-43: a bound written as anything but digits is refused', () => {
  for (const [name] of BOUNDS) {
    for (const value of ['', 'many', 'soon', '-1', '600.5', '6e2', ' 600']) {
      assert.deepEqual(refused({ ...env, [name]: value }), [name]);
    }
  }
});

test('WRK-27 WRK-43: unset bounds take the policy of the requirements, on a loopback host', () => {
  const settings = parsed(env);
  assert.deepEqual(
    [
      settings.WORKER_ACTIVITY_SLOTS,
      settings.WORKER_WORKFLOW_SLOTS,
      // The step deadline plus 60 s.
      settings.WORKER_SHUTDOWN_GRACE_MS,
      settings.WORKER_SHUTDOWN_CANCEL_MS,
      settings.WORKER_SHUTDOWN_CLEANUP_MS,
      settings.HEALTH_READY_TIMEOUT_MS,
      settings.HEALTH_HOST,
      settings.HEALTH_PORT,
    ],
    [20, 40, 360_000, 30_000, 20_000, 2_000, '127.0.0.1', 8081],
  );
});

test('WRK-51: writer routes have no default and must be JSON of the routes', () => {
  for (const value of ['', 'secret-canary', '[]', '{"other":{}}']) {
    assert.deepEqual(refused({ ...env, WRITER_ROUTES: value }), [
      'WRITER_ROUTES',
    ]);
  }
  assert.deepEqual(refused(without(env, 'WRITER_ROUTES')), ['WRITER_ROUTES']);
  assert.deepEqual(
    parsed({ ...env, WRITER_ROUTES: WRITER_ROUTES_LIVE }).WRITER_ROUTES,
    { live: liveWriterRoute },
  );
});

test('WRK-51: either route is refused unless its endpoint ends in the send path', () => {
  for (const [mode, route] of [
    ['live', liveWriterRoute],
    ['scripted', scriptedWriterRoute],
  ] as const) {
    for (const endpoint of [
      'https://provider.invalid/v1/completions',
      'https://provider.invalid/v1/chat/completions/x',
      // MOD-142: not an HTTP or HTTPS address.
      'ftp://provider.invalid/v1/chat/completions',
    ]) {
      assert.deepEqual(
        refused({
          ...env,
          WRITER_ROUTES: JSON.stringify({ [mode]: { ...route, endpoint } }),
        }),
        ['WRITER_ROUTES'],
      );
    }
  }
});

test('WRK-49: the payload key ring is required and refused when it is not a ring', () => {
  for (const value of ['', 'secret-canary', '{}', '{"current":{"id":"k1"}}']) {
    assert.deepEqual(refused({ ...env, PAYLOAD_CODEC_KEYS: value }), [
      'PAYLOAD_CODEC_KEYS',
    ]);
  }
  assert.deepEqual(refused(without(env, 'PAYLOAD_CODEC_KEYS')), [
    'PAYLOAD_CODEC_KEYS',
  ]);
  assert.equal(parsed(env).PAYLOAD_CODEC_KEYS.current.id, 'k1');
});

test('WRK-31 WRK-52: each channel is optional and refused when it is not a Redis URL', () => {
  for (const name of ['REDIS_URL', 'PREVIEW_REDIS_URL'] as const) {
    assert.equal(parsed(env)[name], undefined);
    assert.equal(
      parsed({ ...env, [name]: 'redis://u:p@127.0.0.1:1' })[name],
      'redis://u:p@127.0.0.1:1',
    );
    for (const value of ['secret-canary', 'http://127.0.0.1:1']) {
      assert.deepEqual(refused({ ...env, [name]: value }), [name]);
    }
  }
});

test('WRK-31: the tracing settings are accepted whatever they hold, or unset', () => {
  for (const value of ['', 'not a URL']) {
    const settings = parsed({
      ...env,
      AGENT_TRACING_ENDPOINT: value,
      AGENT_TRACING_API_KEY: value,
    });
    assert.equal(settings.AGENT_TRACING_ENDPOINT, value);
    assert.equal(settings.AGENT_TRACING_API_KEY, value);
  }
});

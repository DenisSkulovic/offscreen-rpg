import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OPTIONAL_EXCLUDED_SERVICES,
  PLATFORM_SERVICE_CATALOG,
  parsePlatformServiceSelection,
} from './platform-plan.mjs';

test('parsePlatformServiceSelection rejects duplicates and alias mixing', () => {
  const duplicate = parsePlatformServiceSelection('release', 'redis,redis');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.refusal.id, 'invalid-services');

  const mixed = parsePlatformServiceSelection('release', 'core,redis');
  assert.equal(mixed.ok, false);
  assert.equal(mixed.refusal.id, 'invalid-services');
});

test('OPTIONAL_EXCLUDED_SERVICES and PLATFORM_SERVICE_CATALOG stay stable', () => {
  assert.deepEqual(OPTIONAL_EXCLUDED_SERVICES, [
    'redis',
    'rabbitmq',
    'observability',
  ]);
  assert.deepEqual(PLATFORM_SERVICE_CATALOG, [
    'postgres',
    'object-storage',
    'temporal',
    'gateway',
    'redis',
    'rabbitmq',
    'observability',
  ]);
});

test('none alias yields empty selection for every profile', () => {
  for (const profileId of ['dev', 'release']) {
    const parsed = parsePlatformServiceSelection(profileId, 'none');
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.selected, []);
  }
});

for (const [profileId, expected] of [
  ['dev', ['postgres', 'object-storage', 'temporal']],
  ['release', ['postgres', 'object-storage', 'temporal', 'gateway']],
]) {
  test(`core alias on ${profileId}`, () => {
    const parsed = parsePlatformServiceSelection(profileId, 'core');
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.selected, expected);
  });
}

test('all alias expands to each profile supported catalog order', () => {
  assert.deepEqual(parsePlatformServiceSelection('dev', 'all'), {
    ok: true,
    selected: [
      'postgres',
      'object-storage',
      'temporal',
      'redis',
      'rabbitmq',
      'observability',
    ],
  });
  assert.deepEqual(parsePlatformServiceSelection('release', 'all'), {
    ok: true,
    selected: [...PLATFORM_SERVICE_CATALOG],
  });
});

test('explicit mixed input is reordered to catalog order', () => {
  const parsed = parsePlatformServiceSelection('release', 'redis,postgres,temporal');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.selected, [
    'postgres',
    'temporal',
    'redis',
  ]);
});

test('dev rejects gateway and unknown services', () => {
  const gateway = parsePlatformServiceSelection('dev', 'gateway');
  assert.equal(gateway.ok, false);
  assert.equal(gateway.refusal.id, 'unsupported-service');

  const unknown = parsePlatformServiceSelection('dev', 'not-a-service');
  assert.equal(unknown.ok, false);
  assert.equal(unknown.refusal.id, 'invalid-services');
});

test('non-string services are rejected', () => {
  // @ts-expect-error deliberate bad input
  const parsed = parsePlatformServiceSelection('dev', 42);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.refusal.id, 'invalid-services');
});

test('retired planner exports stay absent', async () => {
  const ns = await import('./platform-plan.mjs');
  for (const symbol of [
    'buildPlatformPlan',
    'runPlatformPlan',
    'corePhases',
    'defaultPlatformRunner',
    'runEnsurePreflight',
  ]) {
    assert.equal(symbol in ns, false);
  }
});
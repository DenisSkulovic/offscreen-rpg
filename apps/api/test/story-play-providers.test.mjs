import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { readInspectionConfig } from '../dist/src/config/env.schema.js';
import { CommandDependencies } from '../dist/src/modules/story-play/command-dependencies.js';

const INSPECTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const STORY = '33333333-3333-4333-8333-333333333333';

function launchDeps(inspection) {
  const commandDependencies = new CommandDependencies(
    {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: {},
      writer: { policy: {} },
      execution: {},
      inspection,
    },
    { db: {} },
    undefined,
  );
  return commandDependencies.requireConfigured().deps;
}

function recordingTx() {
  const rows = [];
  return { rows, insert: () => ({ values: async (row) => rows.push(row) }) };
}

test('API-3 outside development-poc the refusing defaults stay bound', () => {
  for (const env of [
    {},
    { OFFSCREEN_DEPLOYMENT: 'staging' },
    { OFFSCREEN_DEPLOYMENT: 'production' },
  ]) {
    const deps = launchDeps(readInspectionConfig(env));
    assert.equal(deps.designate, undefined);
    assert.equal(deps.holdPermitted, undefined);
  }
  assert.equal(launchDeps(undefined).designate, undefined);
});

test('API-3 API-5 an allowlist outside development-poc refuses to boot', () => {
  assert.throws(
    () => readInspectionConfig({ DEV_INSPECTORS: INSPECTOR }),
    /DEV_INSPECTORS/,
  );
});

test('API-26 only an allowlisted actor is designated or may hold', async () => {
  const deps = launchDeps(
    readInspectionConfig({
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      DEV_INSPECTORS: INSPECTOR,
    }),
  );
  const tx = recordingTx();

  assert.equal(
    await deps.designate(tx, { userId: OTHER }, STORY),
    'inspection_not_permitted',
  );
  assert.equal(await deps.holdPermitted(tx, { userId: OTHER }), false);
  assert.equal(tx.rows.length, 0);

  assert.equal(
    await deps.designate(tx, { userId: INSPECTOR }, STORY),
    'designated',
  );
  assert.equal(await deps.holdPermitted(tx, { userId: INSPECTOR }), true);
  assert.deepEqual(tx.rows, [
    {
      storyId: STORY,
      userId: INSPECTOR,
      grantedBy: INSPECTOR,
      purpose: 'development-inspection',
    },
  ]);
});

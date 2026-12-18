import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);

test('ENT-19 the root exposes exactly the six runtime names', () => {
  const api = require('@offscreen/entitlements');
  assert.deepEqual(Object.keys(api).sort(), [
    'DEFAULT_DAILY_STEPS',
    'FEATURES',
    'checkFeature',
    'checkQuota',
    'readFeatures',
    'setFeature',
  ]);
});

test('ENT-20 the db entry exposes exactly the two tables', () => {
  const api = require('@offscreen/entitlements/db');
  assert.deepEqual(Object.keys(api).sort(), [
    'entitlementChange',
    'entitlementFeature',
  ]);
});

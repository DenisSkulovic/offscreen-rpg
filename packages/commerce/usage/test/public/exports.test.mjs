import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);
const names = (entry) => Object.keys(require(entry)).sort();

test('USG-52 the root exposes exactly the one runtime name', () => {
  assert.deepEqual(names('@offscreen/usage'), ['createUsageReadServices']);
});

test('USG-53 the administration entry exposes exactly the one runtime name', () => {
  assert.deepEqual(names('@offscreen/usage/administration'), [
    'createAdministrationServices',
  ]);
});

test('USG-54 the composition entry exposes exactly the one runtime name', () => {
  assert.deepEqual(names('@offscreen/usage/composition'), [
    'createUsageServices',
  ]);
});

test('USG-55 the db entry exposes exactly its constants and tables', () => {
  assert.deepEqual(names('@offscreen/usage/db'), [
    'ATTEMPT_STATES',
    'MODES',
    'WINDOWS',
    'usageAccount',
    'usageAllocation',
    'usageAttempt',
    'usageFreezeChange',
    'usageLimit',
    'usageLimitChange',
    'usageLimitWindow',
    'usageMeter',
    'usageMeterDay',
    'usageOperation',
    'usageOperationWindow',
    'usageSettlement',
  ]);
});

test('USG-60 the testing entry exposes exactly the fake and the seeding services', () => {
  assert.deepEqual(names('@offscreen/usage/testing'), [
    'createSeedingServices',
    'fakeUsage',
  ]);
});

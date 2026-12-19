import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);
const names = (entry) => Object.keys(require(entry)).sort();

test('USG-52 the root exposes exactly the four runtime names', () => {
  assert.deepEqual(names('@offscreen/usage'), [
    'clearance',
    'countOperations',
    'liveHeld',
    'readOperation',
  ]);
});

test('USG-53 the administration entry exposes exactly the eight runtime names', () => {
  assert.deepEqual(names('@offscreen/usage/administration'), [
    'acknowledgeFlag',
    'createAccount',
    'financeTransaction',
    'readAccountUsage',
    'readOperation',
    'resolveAttempt',
    'setAccountEnabled',
    'setLimit',
  ]);
});

test('USG-54 the composition entry exposes exactly the fourteen runtime names', () => {
  assert.deepEqual(names('@offscreen/usage/composition'), [
    'attemptClearance',
    'authorizeAttempt',
    'bindExecution',
    'checkHeadroom',
    'clearance',
    'closeOperation',
    'deliverability',
    'financeTransaction',
    'lockPayer',
    'openOperation',
    'readOperation',
    'releaseAttempt',
    'reserveAttempt',
    'settleAttempt',
  ]);
});

test('USG-55 the db entry exposes exactly its constants and tables', () => {
  assert.deepEqual(names('@offscreen/usage/db'), [
    'ATTEMPT_STATES',
    'FLAGS',
    'MODES',
    'SETTLEMENT_KINDS',
    'WINDOWS',
    'usageAccount',
    'usageAttempt',
    'usageFlag',
    'usageLimit',
    'usageLimitChange',
    'usageOperation',
    'usageSettlement',
    'usageTotal',
  ]);
});

test('USG-60 the testing entry exposes exactly the four account and attempt operations', () => {
  assert.deepEqual(names('@offscreen/usage/testing'), [
    'createAccount',
    'resolveAttempt',
    'setAccountEnabled',
    'setLimit',
  ]);
});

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

test(
  'USG-53 the administration entry exposes exactly the ten runtime names',
  { todo: 'not built: metering surface (USG-D02-02)' },
  () => {
    assert.deepEqual(names('@offscreen/usage/administration'), [
      'acknowledgeFlag',
      'createAccount',
      'financeTransaction',
      'readAccountSpending',
      'readAccountUsage',
      'readOperation',
      'resolveAttempt',
      'retireLimit',
      'setAccountEnabled',
      'setLimit',
    ]);
  },
);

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

test(
  'USG-55 the db entry exposes exactly its constants and tables',
  { todo: 'not built: metering surface (USG-D02-02)' },
  () => {
    assert.deepEqual(names('@offscreen/usage/db'), [
      'ATTEMPT_STATES',
      'FLAGS',
      'MODES',
      'SETTLEMENT_KINDS',
      'WINDOWS',
      'usageAccount',
      'usageAllocation',
      'usageAttempt',
      'usageFlag',
      'usageLimit',
      'usageLimitChange',
      'usageLimitWindow',
      'usageMeter',
      'usageMeterDay',
      'usageOperation',
      'usageOperationWindow',
      'usageSettlement',
    ]);
  },
);

test(
  'USG-60 the testing entry exposes exactly the five account, limit and attempt operations',
  { todo: 'not built: metering surface (USG-D02-02)' },
  () => {
    assert.deepEqual(names('@offscreen/usage/testing'), [
      'createAccount',
      'resolveAttempt',
      'retireLimit',
      'setAccountEnabled',
      'setLimit',
    ]);
  },
);

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);
const names = (entry) => Object.keys(require(entry)).sort();

test('USG-52 the root exposes exactly the one runtime name', () => {
  assert.deepEqual(names('@offscreen/usage'), ['readOperation']);
});

test('USG-53 the administration entry exposes exactly the eleven runtime names', () => {
  assert.deepEqual(names('@offscreen/usage/administration'), [
    'createAccount',
    'financeTransaction',
    'listUsageAccounts',
    'readAccountSpending',
    'readAccountUsage',
    'readOperation',
    'readPlatformFreeze',
    'readPlatformLimits',
    'retireLimit',
    'setFreeze',
    'setLimit',
  ]);
});

test('USG-54 the composition entry exposes exactly the eighteen runtime names', () => {
  assert.deepEqual(names('@offscreen/usage/composition'), [
    'attemptClearance',
    'authorizeAttempt',
    'bindExecution',
    'checkHeadroom',
    'claimReconciliations',
    'closeOperation',
    'correctAttempt',
    'deliverability',
    'financeTransaction',
    'lockPayer',
    'openOperation',
    'postponeReconciliation',
    'readOperation',
    'recordEffect',
    'releaseAttempt',
    'reserveAttempt',
    'settleAttempt',
    'usageOf',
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

test('USG-60 the testing entry exposes exactly the fake and the four account, freeze and limit operations', () => {
  assert.deepEqual(names('@offscreen/usage/testing'), [
    'createAccount',
    'fakeUsage',
    'retireLimit',
    'setFreeze',
    'setLimit',
  ]);
});

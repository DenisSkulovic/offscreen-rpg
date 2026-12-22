import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);
const names = (entry) => Object.keys(require(entry)).sort();

test('USG-52 the root exposes exactly the two runtime names', () => {
  assert.deepEqual(names('@offscreen/usage'), ['clearance', 'readOperation']);
});

test('USG-53 the administration entry exposes exactly the thirteen runtime names', () => {
  assert.deepEqual(names('@offscreen/usage/administration'), [
    'acknowledgeFlag',
    'createAccount',
    'financeTransaction',
    'listUsageAccounts',
    'readAccountSpending',
    'readAccountUsage',
    'readOperation',
    'readPlatformFreeze',
    'readPlatformLimits',
    'resolveAttempt',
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
    'clearance',
    'closeOperation',
    'correctAttempt',
    'deliverability',
    'financeTransaction',
    'lockPayer',
    'openOperation',
    'postponeReconciliation',
    'readOperation',
    'releaseAttempt',
    'reserveAttempt',
    'settleAttempt',
    'usageOf',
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
    'usageAllocation',
    'usageAttempt',
    'usageFlag',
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

test('USG-60 the testing entry exposes exactly the fake and the five account, freeze, limit and attempt operations', () => {
  assert.deepEqual(names('@offscreen/usage/testing'), [
    'createAccount',
    'fakeUsage',
    'resolveAttempt',
    'retireLimit',
    'setFreeze',
    'setLimit',
  ]);
});

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package compiles to CommonJS; `require` lists its own exports without the interop names.
const require = createRequire(import.meta.url);
const names = (entry) => Object.keys(require(entry)).sort();
/** The services an entry returns, by property: the class each one is. */
const services = (entry, create) =>
  Object.fromEntries(
    Object.entries(require(entry)[create]()).map(([name, service]) => [
      name,
      service.constructor.name,
    ]),
  );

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

const REPORTS = { reports: 'UsageReportService' };
const FINANCE = { finance: 'FinanceTransactionService' };
const ACCOUNTS = { accounts: 'AccountService' };
const LIMITS = { limits: 'LimitService' };

test('USG-52 the root returns the reports', () => {
  assert.deepEqual(
    services('@offscreen/usage', 'createUsageReadServices'),
    REPORTS,
  );
});

test('USG-53 administration returns the finance, account, limit and report services', () => {
  assert.deepEqual(
    services('@offscreen/usage/administration', 'createAdministrationServices'),
    { ...FINANCE, ...ACCOUNTS, ...LIMITS, ...REPORTS },
  );
});

test('USG-54 composition returns each service funded work calls, under its own name', () => {
  assert.deepEqual(
    services('@offscreen/usage/composition', 'createUsageServices'),
    {
      ...FINANCE,
      ...ACCOUNTS,
      operations: 'OperationService',
      attempts: 'AttemptService',
      settlement: 'SettlementService',
      ...REPORTS,
    },
  );
});

test('USG-60 seeding returns the account and limit services', () => {
  assert.deepEqual(
    services('@offscreen/usage/testing', 'createSeedingServices'),
    { ...ACCOUNTS, ...LIMITS },
  );
});

import assert from 'node:assert/strict';
import * as root from '@offscreen/usage';
import * as administration from '@offscreen/usage/administration';
import * as composition from '@offscreen/usage/composition';
import * as tables from '@offscreen/usage/db';
import * as testing from '@offscreen/usage/testing';
import { test } from 'vitest';

// The built package, as a consumer resolves it.
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();
/** The services an entry returns, by property: the class each one is. */
const classesOf = (services: object) =>
  Object.fromEntries(
    Object.entries(services).map(([name, service]: [string, object]) => [
      name,
      service.constructor.name,
    ]),
  );

test('USG-52 the root exposes exactly the one runtime name', () => {
  assert.deepEqual(exportsOf(root), ['createUsageReadServices']);
});

test('USG-53 the administration entry exposes exactly the one runtime name', () => {
  assert.deepEqual(exportsOf(administration), ['createAdministrationServices']);
});

test('USG-54 the composition entry exposes exactly the one runtime name', () => {
  assert.deepEqual(exportsOf(composition), ['createUsageServices']);
});

test('USG-55 the db entry exposes exactly its constants and tables', () => {
  assert.deepEqual(exportsOf(tables), [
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
  assert.deepEqual(exportsOf(testing), ['createSeedingServices', 'fakeUsage']);
});

const REPORTS = { reports: 'UsageReportService' };
const FINANCE = { finance: 'FinanceTransactionService' };
const ACCOUNTS = { accounts: 'AccountService' };
const LIMITS = { limits: 'LimitService' };

test('USG-52 the root returns the reports', () => {
  assert.deepEqual(classesOf(root.createUsageReadServices()), REPORTS);
});

test('USG-53 administration returns the finance, account, limit and report services', () => {
  assert.deepEqual(classesOf(administration.createAdministrationServices()), {
    ...FINANCE,
    ...ACCOUNTS,
    ...LIMITS,
    ...REPORTS,
  });
});

test('USG-54 composition returns each service funded work calls, under its own name', () => {
  assert.deepEqual(classesOf(composition.createUsageServices()), {
    ...FINANCE,
    ...ACCOUNTS,
    operations: 'OperationService',
    attempts: 'AttemptService',
    settlement: 'SettlementService',
    ...REPORTS,
  });
});

test('USG-60 seeding returns the account and limit services', () => {
  assert.deepEqual(classesOf(testing.createSeedingServices()), {
    ...ACCOUNTS,
    ...LIMITS,
  });
});

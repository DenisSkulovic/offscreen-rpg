import * as root from '@offscreen/usage';
import * as administration from '@offscreen/usage/administration';
import * as composition from '@offscreen/usage/composition';
import * as tables from '@offscreen/usage/db';
import * as testing from '@offscreen/usage/testing';
import { expect, test } from 'vitest';

/** The services an entry returns, by property: the class each one is. */
function listClasses(services: object): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(services).map(([name, service]: [string, object]) => [
      name,
      service.constructor.name,
    ]),
  );
}

test.each([
  {
    entry: '@offscreen/usage',
    module: root,
    names: ['createUsageReadServices'],
  },
  {
    entry: '@offscreen/usage/administration',
    module: administration,
    names: ['createAdministrationServices'],
  },
  {
    entry: '@offscreen/usage/composition',
    module: composition,
    names: ['createUsageServices'],
  },
  {
    entry: '@offscreen/usage/db',
    module: tables,
    names: [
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
    ],
  },
  {
    entry: '@offscreen/usage/testing',
    module: testing,
    names: ['createFinanceByPayersAlone', 'createSeedingServices', 'fakeUsage'],
  },
])(
  'USG-52 USG-53 USG-54 USG-55 USG-60 $entry exports at runtime exactly its own names',
  ({ module, names }) => {
    expect(Object.keys(module).sort()).toStrictEqual(names);
  },
);

test('USG-228 the root returns the reports', () => {
  const services = root.createUsageReadServices();

  expect(listClasses(services)).toStrictEqual({
    reports: 'UsageReportService',
  });
});

test('USG-229 administration returns the finance, account, limit and report services', () => {
  const services = administration.createAdministrationServices();

  expect(listClasses(services)).toStrictEqual({
    finance: 'FinanceTransactionService',
    accounts: 'AccountService',
    limits: 'LimitService',
    reports: 'UsageReportService',
  });
});

test('USG-230 composition returns each service that funded work calls, under its own name', () => {
  const services = composition.createUsageServices();

  expect(listClasses(services)).toStrictEqual({
    finance: 'FinanceTransactionService',
    accounts: 'AccountService',
    operations: 'OperationService',
    attempts: 'AttemptService',
    settlement: 'SettlementService',
    reports: 'UsageReportService',
  });
});

test('USG-232 seeding returns the account and the limit service', () => {
  const services = testing.createSeedingServices();

  expect(listClasses(services)).toStrictEqual({
    accounts: 'AccountService',
    limits: 'LimitService',
  });
});

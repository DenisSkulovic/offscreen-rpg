// The operator's services, one instance for the tests, with each operation callable by name.
import { createAdministrationServices } from '../../src/account-administration.js';

export type * from '../../src/account-administration.js';

export const administration = createAdministrationServices();
const { accounts, limits, freezes, accountList } = administration;
const { accountUsage, accountSpending, limitUsage, operationViews } =
  administration;

export const createAccount = accounts.createAccount.bind(accounts);
export const setLimit = limits.setLimit.bind(limits);
export const retireLimit = limits.retireLimit.bind(limits);
export const setFreeze = freezes.setFreeze.bind(freezes);
export const readPlatformFreeze = freezes.readPlatformFreeze.bind(freezes);
export const listUsageAccounts =
  accountList.listUsageAccounts.bind(accountList);
export const readAccountUsage =
  accountUsage.readAccountUsage.bind(accountUsage);
export const readAccountSpending =
  accountSpending.readAccountSpending.bind(accountSpending);
export const readPlatformLimits =
  limitUsage.readPlatformLimits.bind(limitUsage);
export const readOperation = operationViews.readOperation.bind(operationViews);

// The operator's services, one instance for the tests, with each operation callable by name.
import { createAdministrationServices } from '../../src/account-administration.js';

export type * from '../../src/account-administration.js';

export const administration = createAdministrationServices();
const { accounts, limits, reports } = administration;

export const createAccount = accounts.createAccount.bind(accounts);
export const setFreeze = accounts.setFreeze.bind(accounts);
export const setLimit = limits.setLimit.bind(limits);
export const retireLimit = limits.retireLimit.bind(limits);
export const readPlatformFreeze = reports.readPlatformFreeze.bind(reports);
export const listUsageAccounts = reports.listUsageAccounts.bind(reports);
export const readAccountUsage = reports.readAccountUsage.bind(reports);
export const readAccountSpending = reports.readAccountSpending.bind(reports);
export const readPlatformLimits = reports.readPlatformLimits.bind(reports);
export const readOperation = reports.readOperation.bind(reports);

import { AccountRepository } from './allowance/accounts/account.repository.js';
import { AccountService } from './allowance/accounts/account.service.js';
import { AttemptRepository } from './spending/attempts/attempt.repository.js';
import { AttemptService } from './spending/attempts/attempt.service.js';
import { DatabaseClockRepository } from './db/database-clock.repository.js';
import { FinanceLockRepository } from './transaction/finance-lock.repository.js';
import { FinanceTransactionService } from './transaction/finance-transaction.service.js';
import { LimitRepository } from './allowance/limits/limit.repository.js';
import { LimitService } from './allowance/limits/limit.service.js';
import { MeterRepository } from './allowance/meters/meter.repository.js';
import { AllocationRepository } from './spending/operations/allocation.repository.js';
import { OperationRepository } from './spending/operations/operation.repository.js';
import { OperationService } from './spending/operations/operation.service.js';
import { UsageReportRepository } from './reports/usage-report.repository.js';
import { UsageReportService } from './reports/usage-report.service.js';
import { SettlementRepository } from './spending/settlement/settlement.repository.js';
import { SettlementService } from './spending/settlement/settlement.service.js';
import type {
  AdministrationServices,
  FundedWorkServices,
  SeedingServices,
  UsageReadServices,
} from './usage-services.types.js';

/** The services operators and funded work both call, over one set of repositories. */
function createCommonServices() {
  const clock = new DatabaseClockRepository();
  const accountRepository = new AccountRepository();
  const limits = new LimitService(
    new LimitRepository(),
    new MeterRepository(),
    accountRepository,
    clock,
  );
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    accounts: new AccountService(accountRepository),
    limits,
    reports: new UsageReportService(
      new UsageReportRepository(),
      accountRepository,
      limits,
      clock,
    ),
  };
}

/** Creates Usage's services for funded work. They hold no state: the database comes with each call. */
export function createUsageServices(): FundedWorkServices {
  const { finance, accounts, limits, reports } = createCommonServices();
  const clock = new DatabaseClockRepository();
  const operationRepository = new OperationRepository();
  const allocationRepository = new AllocationRepository(new MeterRepository());
  const attemptRepository = new AttemptRepository();
  return {
    finance,
    accounts,
    operations: new OperationService(
      operationRepository,
      allocationRepository,
      accounts,
      limits,
      clock,
    ),
    attempts: new AttemptService(
      attemptRepository,
      operationRepository,
      allocationRepository,
      accounts,
    ),
    settlement: new SettlementService(
      new SettlementRepository(),
      attemptRepository,
      operationRepository,
      allocationRepository,
      clock,
    ),
    reports,
  };
}

/** Creates the read-only views. */
export function createUsageReadServices(): UsageReadServices {
  const { reports } = createCommonServices();
  return { reports };
}

/** Creates the services an operator works with: accounts and their freeze, limits and the reads. */
export function createAdministrationServices(): AdministrationServices {
  return createCommonServices();
}

/** Creates the services that seed accounts, limits and freezes in integration tests (USG-60). */
export function createSeedingServices(): SeedingServices {
  const { accounts, limits } = createCommonServices();
  return { accounts, limits };
}

import { AccountRepository } from './allowance/accounts/account.repository.js';
import { AccountService } from './allowance/accounts/account.service.js';
import { AttemptRepository } from './spending/attempts/attempt.repository.js';
import { AttemptService } from './spending/attempts/attempt.service.js';
import { DatabaseClockRepository } from './db/database-clock.repository.js';
import { FinanceLockRepository } from './transaction/finance-lock.repository.js';
import { FinanceTransactionService } from './transaction/finance-transaction.service.js';
import { LimitRepository } from './allowance/limits/limit.repository.js';
import { LimitService } from './allowance/limits/limit.service.js';
import { MeterMovementRepository } from './allowance/meters/meter-movement.repository.js';
import { MeterRepository } from './allowance/meters/meter.repository.js';
import { AllocationRepository } from './spending/operations/allocation.repository.js';
import { OperationRepository } from './spending/operations/operation.repository.js';
import { OperationService } from './spending/operations/operation.service.js';
import { AccountListRepository } from './reports/account-list.repository.js';
import { UsageReportRepository } from './reports/usage-report.repository.js';
import { UsageReportService } from './reports/usage-report.service.js';
import { SettlementRepository } from './spending/settlement/settlement.repository.js';
import { SettlementService } from './spending/settlement/settlement.service.js';
import type {
  AdministrationServices,
  UsageServices,
  SeedingServices,
  UsageReadServices,
} from './usage-services.types.js';

interface CommonServices {
  readonly finance: FinanceTransactionService;
  readonly accounts: AccountService;
  readonly limits: LimitService;
  readonly reports: UsageReportService;
}

/** Creates Usage's services for funded work (USG-230). They hold no state: the database comes with each call. */
export function createUsageServices(): UsageServices {
  const { finance, accounts, limits, reports } = createCommonServices();
  const clock = new DatabaseClockRepository();
  const operationRepository = new OperationRepository();
  const allocationRepository = new AllocationRepository();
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

/** Creates the read-only views (USG-228). */
export function createUsageReadServices(): UsageReadServices {
  const { reports } = createCommonServices();
  return { reports };
}

/** Creates the services an operator works with: accounts and their freeze, limits and the reads (USG-229). */
export function createAdministrationServices(): AdministrationServices {
  return createCommonServices();
}

/** Creates the services that seed accounts, limits and freezes in integration tests (USG-232). */
export function createSeedingServices(): SeedingServices {
  const { accounts, limits } = createCommonServices();
  return { accounts, limits };
}

/** The services operators and funded work both call, over one set of repositories. */
function createCommonServices(): CommonServices {
  const clock = new DatabaseClockRepository();
  const accountRepository = new AccountRepository();
  const locks = new FinanceLockRepository();
  const limits = new LimitService(
    new LimitRepository(),
    new MeterRepository(),
    accountRepository,
    clock,
    locks,
  );
  return {
    finance: new FinanceTransactionService(
      locks,
      new MeterMovementRepository(),
    ),
    accounts: new AccountService(accountRepository, locks),
    limits,
    reports: new UsageReportService(
      new UsageReportRepository(),
      new AccountListRepository(),
      accountRepository,
      limits,
      clock,
    ),
  };
}

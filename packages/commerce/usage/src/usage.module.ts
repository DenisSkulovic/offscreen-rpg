import { AccountRepository } from './accounts/account.repository.js';
import { AccountService } from './accounts/account.service.js';
import { AttemptRepository } from './attempts/attempt.repository.js';
import { AttemptService } from './attempts/attempt.service.js';
import { DatabaseClockRepository } from './finance/database-clock.repository.js';
import { FinanceLockRepository } from './finance/finance-lock.repository.js';
import { FinanceTransactionService } from './finance/finance-transaction.service.js';
import { LimitRepository } from './limits/limit.repository.js';
import { LimitService } from './limits/limit.service.js';
import { MeterRepository } from './meters/meter.repository.js';
import { OperationRepository } from './operations/operation.repository.js';
import { OperationService } from './operations/operation.service.js';
import { UsageReportRepository } from './reports/usage-report.repository.js';
import { UsageReportService } from './reports/usage-report.service.js';
import { SettlementRepository } from './settlement/settlement.repository.js';
import { SettlementService } from './settlement/settlement.service.js';
import type {
  AdministrationServices,
  SeedingServices,
  UsageReadServices,
  UsageServices,
} from './usage-services.types.js';

/** Creates Usage's services for funded work. They hold no state: the database comes with each call. */
export function createUsageServices(): UsageServices {
  const meters = new MeterRepository();
  const clock = new DatabaseClockRepository();
  const accountRepository = new AccountRepository();
  const accounts = new AccountService(accountRepository);
  const limits = new LimitService(
    new LimitRepository(),
    meters,
    accountRepository,
    clock,
  );
  const operationRepository = new OperationRepository(meters);
  const operations = new OperationService(
    operationRepository,
    accounts,
    limits,
    clock,
  );
  const attemptRepository = new AttemptRepository();
  const attempts = new AttemptService(
    attemptRepository,
    operationRepository,
    accounts,
  );
  const settlement = new SettlementService(
    new SettlementRepository(),
    attemptRepository,
    operationRepository,
    clock,
  );
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    payers: accounts,
    admission: operations,
    operations,
    attempts,
    settlement,
    reconciliation: settlement,
    clearance: {
      deliverability: operations.deliverability.bind(operations),
      attemptClearance: attempts.attemptClearance.bind(attempts),
    },
    reads: new UsageReportService(
      new UsageReportRepository(),
      accountRepository,
      limits,
      clock,
    ),
  };
}

/** Creates the read-only views. */
export function createUsageReadServices(): UsageReadServices {
  const { operationViews } = createAdministrationServices();
  return { operationViews };
}

/** Creates the services an operator works with: accounts, limits, freezes and their reads. */
export function createAdministrationServices(): AdministrationServices {
  const clock = new DatabaseClockRepository();
  const accountRepository = new AccountRepository();
  const accounts = new AccountService(accountRepository);
  const limits = new LimitService(
    new LimitRepository(),
    new MeterRepository(),
    accountRepository,
    clock,
  );
  const reports = new UsageReportService(
    new UsageReportRepository(),
    accountRepository,
    limits,
    clock,
  );
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    accounts,
    limits,
    freezes: {
      setFreeze: accounts.setFreeze.bind(accounts),
      readPlatformFreeze: reports.readPlatformFreeze.bind(reports),
    },
    operationViews: reports,
    accountList: reports,
    accountUsage: reports,
    accountSpending: reports,
    limitUsage: reports,
  };
}

/** Creates the operations that seed accounts, limits and freezes in integration tests (USG-60). */
export function createSeedingServices(): SeedingServices {
  const { accounts, limits, freezes } = createAdministrationServices();
  return { accounts, limits, freezes };
}

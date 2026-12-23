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

/**
 * Creates Usage's services for funded work. They hold no state: the database comes with each call.
 * Beyond what every consumer fakes, `operations` answers the headroom check (USG-12).
 */
export function createUsageServices(): UsageServices & {
  readonly operations: Pick<OperationService, 'checkHeadroom'>;
} {
  const { finance, accounts, limits, reports } = createCommonServices();
  const clock = new DatabaseClockRepository();
  const operationRepository = new OperationRepository(new MeterRepository());
  const attemptRepository = new AttemptRepository();
  return {
    finance,
    accounts,
    operations: new OperationService(
      operationRepository,
      accounts,
      limits,
      clock,
    ),
    attempts: new AttemptService(
      attemptRepository,
      operationRepository,
      accounts,
    ),
    settlement: new SettlementService(
      new SettlementRepository(),
      attemptRepository,
      operationRepository,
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

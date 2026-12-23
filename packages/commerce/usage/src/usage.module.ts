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
import { AccountListService } from './reading/account-list.service.js';
import { AccountSpendingRepository } from './reading/account-spending.repository.js';
import { AccountSpendingService } from './reading/account-spending.service.js';
import { AccountTotalsRepository } from './reading/account-totals.repository.js';
import { AccountUsageService } from './reading/account-usage.service.js';
import { LimitUsageService } from './reading/limit-usage.service.js';
import { OperationViewRepository } from './reading/operation-view.repository.js';
import { OperationViewService } from './reading/operation-view.service.js';
import { ReconciliationRepository } from './reconciling/reconciliation.repository.js';
import { ReconciliationService } from './reconciling/reconciliation.service.js';
import { CostCorrectionService } from './settling/cost-correction.service.js';
import { SettlementRepository } from './settling/settlement.repository.js';
import { SettlementService } from './settling/settlement.service.js';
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
  const settlements = new SettlementRepository();
  const corrections = new CostCorrectionService(
    operationRepository,
    settlements,
  );
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    payers: accounts,
    admission: operations,
    operations,
    attempts,
    settlement: new SettlementService(
      attemptRepository,
      operationRepository,
      settlements,
      corrections,
    ),
    reconciliation: new ReconciliationService(
      new ReconciliationRepository(),
      attemptRepository,
      corrections,
      clock,
    ),
    clearance: {
      deliverability: operations.deliverability.bind(operations),
      attemptClearance: attempts.attemptClearance.bind(attempts),
    },
    reads: createUsageReadServices().operationViews,
  };
}

/** Creates the read-only views. */
export function createUsageReadServices(): UsageReadServices {
  return {
    operationViews: new OperationViewService(new OperationViewRepository()),
  };
}

/** Creates the services an operator works with: accounts, limits, freezes and their reads. */
export function createAdministrationServices(): AdministrationServices {
  const accountRepository = new AccountRepository();
  const accounts = new AccountService(accountRepository);
  const reconciliations = new ReconciliationRepository();
  const clock = new DatabaseClockRepository();
  const limits = new LimitService(
    new LimitRepository(),
    new MeterRepository(),
    accountRepository,
    clock,
  );
  const limitUsage = new LimitUsageService(limits, clock);
  return {
    ...createUsageReadServices(),
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    accounts,
    limits,
    freezes: accounts,
    accountList: new AccountListService(
      accountRepository,
      new AccountTotalsRepository(),
      reconciliations,
    ),
    accountUsage: new AccountUsageService(
      accountRepository,
      limitUsage,
      reconciliations,
    ),
    accountSpending: new AccountSpendingService(
      accountRepository,
      new AccountSpendingRepository(),
    ),
    limitUsage,
  };
}

/** Creates the operations that seed accounts, limits and freezes in integration tests (USG-60). */
export function createSeedingServices(): SeedingServices {
  const accountRepository = new AccountRepository();
  const accounts = new AccountService(accountRepository);
  return {
    accounts,
    limits: new LimitService(
      new LimitRepository(),
      new MeterRepository(),
      accountRepository,
      new DatabaseClockRepository(),
    ),
    freezes: accounts,
  };
}

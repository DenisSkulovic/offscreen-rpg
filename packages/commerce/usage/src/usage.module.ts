import { AccountRepository } from './accounts/account.repository.js';
import { AccountService } from './accounts/account.service.js';
import { AdmissionRepository } from './admitting/admission.repository.js';
import { AdmissionService } from './admitting/admission.service.js';
import { AttemptRepository } from './attempting/attempt.repository.js';
import { AttemptService } from './attempting/attempt.service.js';
import { ClearanceRepository } from './clearing/clearance.repository.js';
import { ClearanceService } from './clearing/clearance.service.js';
import { DatabaseClockRepository } from './finance/database-clock.repository.js';
import { FinanceLockRepository } from './finance/finance-lock.repository.js';
import { FinanceTransactionService } from './finance/finance-transaction.service.js';
import { AllocationMoneyService } from './ledger/allocation-money.service.js';
import { LedgerRepository } from './ledger/ledger.repository.js';
import { LimitRepository } from './limits/limit.repository.js';
import { LimitService } from './limits/limit.service.js';
import { MeterRepository } from './meters/meter.repository.js';
import { OperationRepository } from './operating/operation.repository.js';
import { OperationService } from './operating/operation.service.js';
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
export function createUsageServices(): UsageServices & {
  readonly admission: AdmissionService;
} {
  const ledger = new LedgerRepository();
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
  const money = new AllocationMoneyService(ledger, meters);
  const settlements = new SettlementRepository();
  const corrections = new CostCorrectionService(ledger, settlements, money);
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    payers: accounts,
    admission: new AdmissionService(
      accounts,
      limits,
      new AdmissionRepository(meters),
      clock,
    ),
    operations: new OperationService(new OperationRepository(), ledger, meters),
    attempts: new AttemptService(
      new AttemptRepository(),
      ledger,
      accounts,
      money,
    ),
    settlement: new SettlementService(ledger, settlements, money, corrections),
    reconciliation: new ReconciliationService(
      new ReconciliationRepository(),
      ledger,
      corrections,
      clock,
    ),
    clearance: new ClearanceService(new ClearanceRepository()),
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

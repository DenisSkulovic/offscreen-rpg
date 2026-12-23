import type { AccountService } from './accounts/account.service.js';
import type { AttemptService } from './attempts/attempt.service.js';
import type { FinanceTransactionService } from './finance/finance-transaction.service.js';
import type { OperationService } from './operations/operation.service.js';
import type { LimitService } from './limits/limit.service.js';
import type { UsageReportService } from './reports/usage-report.service.js';
import type { SettlementService } from './settlement/settlement.service.js';

/** What a consumer of funded work asks of Usage, and what a unit test fakes (USG-54, USG-72). */
export interface UsageServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly payers: Pick<AccountService, 'lockPayer'>;
  readonly admission: Pick<OperationService, 'openOperation'>;
  readonly operations: Pick<
    OperationService,
    'bindExecution' | 'closeOperation'
  >;
  readonly attempts: Pick<
    AttemptService,
    'reserveAttempt' | 'authorizeAttempt' | 'releaseAttempt'
  >;
  readonly settlement: Pick<
    SettlementService,
    'recordEffect' | 'settleAttempt'
  >;
  readonly reconciliation: Pick<
    SettlementService,
    'claimReconciliations' | 'correctAttempt' | 'postponeReconciliation'
  >;
  readonly clearance: Pick<OperationService, 'deliverability'> &
    Pick<AttemptService, 'attemptClearance'>;
  readonly reads: Pick<UsageReportService, 'readOperation'>;
}

/** The read-only views. */
export interface UsageReadServices {
  readonly operationViews: Pick<UsageReportService, 'readOperation'>;
}

/** What an operator's services are (USG-53). */
export interface AdministrationServices extends UsageReadServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly accounts: Pick<AccountService, 'createAccount'>;
  readonly limits: LimitService;
  readonly freezes: Pick<AccountService, 'setFreeze'> &
    Pick<UsageReportService, 'readPlatformFreeze'>;
  readonly accountList: Pick<UsageReportService, 'listUsageAccounts'>;
  readonly accountUsage: Pick<UsageReportService, 'readAccountUsage'>;
  readonly accountSpending: Pick<UsageReportService, 'readAccountSpending'>;
  readonly limitUsage: Pick<UsageReportService, 'readPlatformLimits'>;
}

/** What seeds Usage state in integration tests (USG-60). */
export type SeedingServices = Pick<
  AdministrationServices,
  'accounts' | 'limits' | 'freezes'
>;

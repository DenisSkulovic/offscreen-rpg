import type { AccountService } from './allowance/accounts/account.service.js';
import type { AttemptService } from './spending/attempts/attempt.service.js';
import type { FinanceTransactionService } from './transaction/finance-transaction.service.js';
import type { LimitService } from './allowance/limits/limit.service.js';
import type { OperationService } from './spending/operations/operation.service.js';
import type { UsageReportService } from './reports/usage-report.service.js';
import type { SettlementService } from './spending/settlement/settlement.service.js';

/** What a consumer of funded work asks of Usage, and what a unit test fakes (USG-230, USG-72). */
export interface UsageServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly accounts: Pick<AccountService, 'lockPayer'>;
  readonly operations: Pick<
    OperationService,
    'openOperation' | 'bindExecution' | 'closeOperation' | 'readDeliverability'
  >;
  readonly attempts: Pick<
    AttemptService,
    | 'reserveAttempt'
    | 'authorizeAttempt'
    | 'releaseAttempt'
    | 'readAttemptClearance'
  >;
  readonly settlement: Pick<
    SettlementService,
    | 'recordEffect'
    | 'settleAttempt'
    | 'claimReconciliations'
    | 'correctAttempt'
    | 'postponeReconciliation'
  >;
  readonly reports: Pick<UsageReportService, 'findOperation'>;
}

/** What `createUsageServices` returns: beyond what every consumer fakes, the headroom check (USG-12). */
export interface FundedWorkServices extends UsageServices {
  readonly operations: UsageServices['operations'] &
    Pick<OperationService, 'checkHeadroom'>;
}

/** The read-only views (USG-228). */
export interface UsageReadServices {
  readonly reports: Pick<UsageReportService, 'findOperation'>;
}

/** What an operator's services are (USG-229). */
export interface AdministrationServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly accounts: Pick<AccountService, 'createAccount' | 'setFreeze'>;
  readonly limits: Pick<LimitService, 'setLimit' | 'retireLimit'>;
  readonly reports: Pick<
    UsageReportService,
    | 'findOperation'
    | 'listUsageAccounts'
    | 'readAccountUsage'
    | 'readAccountSpending'
    | 'readPlatformLimits'
    | 'findPlatformFreeze'
    | 'findAccountFreeze'
  >;
}

/** What seeds Usage state in integration tests (USG-232). */
export type SeedingServices = Pick<
  AdministrationServices,
  'accounts' | 'limits'
>;

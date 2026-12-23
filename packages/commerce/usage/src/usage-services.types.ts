import type { AccountService } from './accounts/account.service.js';
import type { AdmissionService } from './admitting/admission.service.js';
import type { AttemptService } from './attempting/attempt.service.js';
import type { ClearanceService } from './clearing/clearance.service.js';
import type { FinanceTransactionService } from './finance/finance-transaction.service.js';
import type { OperationService } from './operating/operation.service.js';
import type { FreezeService } from './freezing/freeze.service.js';
import type { LimitService } from './limiting/limit.service.js';
import type { AccountListService } from './reading/account-list.service.js';
import type { AccountSpendingService } from './reading/account-spending.service.js';
import type { AccountUsageService } from './reading/account-usage.service.js';
import type { LimitUsageService } from './reading/limit-usage.service.js';
import type { OperationViewService } from './reading/operation-view.service.js';
import type { ReconciliationService } from './reconciling/reconciliation.service.js';
import type { SettlementService } from './settling/settlement.service.js';

/** What a consumer of funded work asks of Usage, and what a unit test fakes (USG-54, USG-72). */
export interface UsageServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly payers: Pick<AccountService, 'lockPayer'>;
  readonly admission: Pick<AdmissionService, 'openOperation'>;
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
    ReconciliationService,
    'claimReconciliations' | 'correctAttempt' | 'postponeReconciliation'
  >;
  readonly clearance: Pick<
    ClearanceService,
    'deliverability' | 'attemptClearance'
  >;
  readonly reads: Pick<OperationViewService, 'readOperation'>;
}

/** The read-only views. */
export interface UsageReadServices {
  readonly operationViews: OperationViewService;
}

/** What an operator's services are (USG-53). */
export interface AdministrationServices extends UsageReadServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly accounts: Pick<AccountService, 'createAccount'>;
  readonly limits: LimitService;
  readonly freezes: Pick<FreezeService, 'setFreeze' | 'readPlatformFreeze'>;
  readonly accountList: AccountListService;
  readonly accountUsage: AccountUsageService;
  readonly accountSpending: AccountSpendingService;
  readonly limitUsage: Pick<LimitUsageService, 'readPlatformLimits'>;
}

/** What seeds Usage state in integration tests (USG-60). */
export type SeedingServices = Pick<
  AdministrationServices,
  'accounts' | 'limits' | 'freezes'
>;

import type { lockPayer } from './accounts.js';
import type { AdmissionService } from './admitting/admission.service.js';
import type { AttemptService } from './attempting/attempt.service.js';
import type { ClearanceService } from './clearing/clearance.service.js';
import type { FinanceTransactionService } from './finance/finance-transaction.service.js';
import type { OperationService } from './operating/operation.service.js';
import type { readOperation } from './reads.js';
import type { ReconciliationService } from './reconciling/reconciliation.service.js';
import type { SettlementService } from './settling/settlement.service.js';

/** What a consumer of funded work asks of Usage, and what a unit test fakes (USG-54, USG-72). */
export interface UsageServices {
  readonly finance: Pick<FinanceTransactionService, 'financeTransaction'>;
  readonly payers: { readonly lockPayer: typeof lockPayer };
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
  readonly reads: { readonly readOperation: typeof readOperation };
}

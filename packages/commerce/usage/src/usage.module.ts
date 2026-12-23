import { lockPayer } from './accounts.js';
import { AdmissionCheckService } from './admitting/admission-check.service.js';
import { AdmissionRepository } from './admitting/admission.repository.js';
import { AdmissionService } from './admitting/admission.service.js';
import { AttemptRepository } from './attempting/attempt.repository.js';
import { AttemptService } from './attempting/attempt.service.js';
import { ClearanceRepository } from './clearing/clearance.repository.js';
import { ClearanceService } from './clearing/clearance.service.js';
import { LimitCountRepository } from './counting/limit-count.repository.js';
import { LimitCountingService } from './counting/limit-counting.service.js';
import { FinanceLockRepository } from './finance/finance-lock.repository.js';
import { FinanceTransactionService } from './finance/finance-transaction.service.js';
import { AllocationMoneyService } from './ledger/allocation-money.service.js';
import { LedgerRepository } from './ledger/ledger.repository.js';
import { PayerStandingService } from './ledger/payer-standing.service.js';
import { MeterRepository } from './meters/meter.repository.js';
import { OperationRepository } from './operating/operation.repository.js';
import { OperationService } from './operating/operation.service.js';
import { readOperation } from './reads.js';
import { ReconciliationRepository } from './reconciling/reconciliation.repository.js';
import { ReconciliationService } from './reconciling/reconciliation.service.js';
import { CostCorrectionService } from './settling/cost-correction.service.js';
import { SettlementRepository } from './settling/settlement.repository.js';
import { SettlementService } from './settling/settlement.service.js';
import type { UsageServices } from './usage-services.types.js';

/** Creates Usage's services for funded work. They hold no state: the database comes with each call. */
export function createUsageServices(): UsageServices & {
  readonly admission: AdmissionService;
} {
  const ledger = new LedgerRepository();
  const meters = new MeterRepository();
  const payers = new PayerStandingService(ledger);
  const money = new AllocationMoneyService(ledger, meters);
  const settlements = new SettlementRepository();
  const corrections = new CostCorrectionService(ledger, settlements, money);
  return {
    finance: new FinanceTransactionService(new FinanceLockRepository()),
    payers: { lockPayer },
    admission: new AdmissionService(
      new AdmissionCheckService(
        payers,
        new LimitCountingService(new LimitCountRepository()),
      ),
      new AdmissionRepository(),
      meters,
      ledger,
    ),
    operations: new OperationService(new OperationRepository(), ledger, meters),
    attempts: new AttemptService(
      new AttemptRepository(),
      ledger,
      payers,
      money,
    ),
    settlement: new SettlementService(ledger, settlements, money, corrections),
    reconciliation: new ReconciliationService(
      new ReconciliationRepository(),
      ledger,
      corrections,
    ),
    clearance: new ClearanceService(new ClearanceRepository()),
    reads: { readOperation },
  };
}

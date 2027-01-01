import { MeterMovementRepository } from '../allowance/meters/meter-movement.repository.js';
import { FinanceLockRepository } from '../transaction/finance-lock.repository.js';
import { FinanceTransactionService } from '../transaction/finance-transaction.service.js';
import type { UsageServices } from '../usage-services.types.js';

/** Usage's transaction over a real database, without its one lock: only the payers' rows are locked (USG-320). */
export function createFinanceByPayersAlone(): UsageServices['finance'] {
  const locks = new FinanceLockRepository();
  return new FinanceTransactionService(
    {
      waitBriefly: (tx, take) => locks.waitBriefly(tx, take),
      waitBrieflyAtEnd: (tx, take) => locks.waitBrieflyAtEnd(tx, take),
      takeLock: () => Promise.resolve(),
      lockPayers: (tx, payer) => locks.lockPayers(tx, payer),
    },
    new MeterMovementRepository(),
  );
}

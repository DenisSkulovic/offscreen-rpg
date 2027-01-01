import type { Db, Tx } from '@offscreen/db';
import type { FinanceLock } from '../transaction/finance-lock.state.js';
import type { NamedPayer } from '../transaction/payer.types.js';
import type { FinanceTransactionService } from '../transaction/finance-transaction.service.js';
import { refused } from '../transaction/refusal.rules.js';
import type { FinanceResult } from '../transaction/refusal.rules.js';
import type { FakeGateService } from './fake-gate.service.js';
import type { FakeLedgerState } from './fake-ledger.state.js';

/** Usage's lock in memory: one transaction after another, each leaving nothing unless it commits. */
export class FakeTransactionService {
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly gate: FakeGateService,
    private readonly ledger: FakeLedgerState,
    private readonly finance: FinanceTransactionService,
  ) {}

  async financeTransaction<T>(
    db: Db,
    payer: NamedPayer,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<FinanceResult<T>> {
    const told = this.gate.take('financeTransaction', undefined);
    if (told !== undefined) {
      return await this.gate.resolve<'financeTransaction'>(
        told,
        undefined,
        () => refused('busy'),
      );
    }
    // The next transaction waits for this one, whether it commits or fails.
    const turn = Promise.allSettled([this.last]).then(
      async () => await this.restoringUnlessCommitted(db, payer, body),
    );
    this.last = turn;
    return await turn;
  }

  private async restoringUnlessCommitted<T>(
    db: Db,
    payer: NamedPayer,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<FinanceResult<T>> {
    const before = structuredClone(this.ledger.current);
    let committed = false;
    try {
      const result = await this.finance.financeTransaction(
        db,
        payer,
        async (tx, fin) => {
          // A body that is begun again finds what the one before it found (USG-304).
          this.ledger.restore(structuredClone(before));
          return await body(tx, fin);
        },
      );
      committed = result.kind === 'committed';
      return result;
    } finally {
      if (!committed) {
        this.ledger.restore(before);
      }
    }
  }
}

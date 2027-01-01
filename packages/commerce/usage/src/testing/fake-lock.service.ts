import type { Tx } from '@offscreen/db';
import type { FinanceLockRepository } from '../transaction/finance-lock.repository.js';
import type { NamedPayer } from '../transaction/payer.types.js';
import type { FakeLedgerState } from './fake-ledger.state.js';

/** Usage's locks in memory: they take nothing, and say whose row a transaction would hold (USG-301). */
export class FakeLockService implements Pick<
  FinanceLockRepository,
  'waitBriefly' | 'waitBrieflyAtEnd' | 'takeLock' | 'lockPayers'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  async waitBriefly<T>(_tx: Tx, take: () => Promise<T>): Promise<T> {
    return await take();
  }

  async waitBrieflyAtEnd(_tx: Tx, take: () => Promise<void>): Promise<void> {
    await take();
  }

  async takeLock(): Promise<void> {
    await Promise.resolve();
  }

  async lockPayers(tx: Tx, payer: NamedPayer): Promise<readonly string[]> {
    if (payer === 'nobody') {
      return [];
    }
    if ('userId' in payer) {
      return this.ledger.current.accounts
        .filter(({ userId }) => userId === payer.userId)
        .map(({ accountId }) => accountId);
    }
    if ('attemptId' in payer) {
      const held = this.ledger.findPayerOfAttempt(payer.attemptId);
      return held === undefined ? [] : [held];
    }
    const operationIds =
      'operationId' in payer
        ? [payer.operationId]
        : await payer.listOperations(tx);
    return operationIds.flatMap(
      (operationId) => this.ledger.findOperation(operationId)?.accountId ?? [],
    );
  }
}

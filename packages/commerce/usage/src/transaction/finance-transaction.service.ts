import type { Db, Tx } from '@offscreen/db';
import { decideFailure } from './database-failure.rules.js';
import type { FinanceLockRepository } from './finance-lock.repository.js';
import { FinanceLock } from './finance-lock.state.js';
import type { FinanceResult } from './refusal.rules.js';

/**
 * The one transaction runner for every change to money. It takes Usage's lock first, so
 * changes are serialized and a total read under the lock stays true until commit. The
 * `FinanceLock` handle proves to every Usage operation that it runs inside that body (USG-44).
 */
export class FinanceTransactionService {
  /** The fake gives a lock that takes nothing (USG-72). */
  constructor(
    private readonly locks: Pick<FinanceLockRepository, 'takeLock'>,
  ) {}

  /** Runs `body` in one transaction under Usage's lock, and answers how it ended (USG-44, USG-256). */
  async financeTransaction<T>(
    db: Db,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<FinanceResult<T>> {
    // A property, so the closure's assignment is not narrowed away at the catch.
    const progress = { locked: false, finished: false };
    try {
      const value = await db.transaction(async (tx) => {
        await this.locks.takeLock(tx);
        progress.locked = true;
        const result = await this.runUnderProof(tx, body);
        progress.finished = true;
        return result;
      });
      return { kind: 'committed', value };
    } catch (error) {
      const failure = decideFailure(error, progress);
      if (failure === undefined) {
        throw error;
      }
      return failure;
    }
  }

  private async runUnderProof<T>(
    tx: Tx,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<T> {
    const fin = FinanceLock.open(tx);
    try {
      return await body(tx, fin);
    } finally {
      FinanceLock.close(fin);
    }
  }
}

import type { Db, Tx } from '@offscreen/db';
import type { MeterMovementRepository } from '../allowance/meters/meter-movement.repository.js';
import type { Movement } from '../allowance/meters/movement.rules.js';
import { decideFailure } from './database-failure.rules.js';
import type { FinanceLockRepository } from './finance-lock.repository.js';
import { FinanceLock } from './finance-lock.state.js';
import { PayerNotHeld } from './payer.errors.js';
import type { NamedPayer } from './payer.types.js';
import type { FinanceResult } from './refusal.rules.js';

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** How often a transaction is begun whose body meets a payer that it does not hold (USG-304). */
const MAX_BEGINNINGS = 3;

/**
 * The one transaction runner for every change to money. It takes Usage's one lock and then the row
 * of each named payer before the body, so changes are serialized and a total read under the locks
 * stays true until commit. What the body settled is added to the totals once, as the last thing
 * before the commit (USG-321). The `FinanceLock` handle proves to every Usage operation that it
 * runs inside that body (USG-44) and for a payer whose row is held (USG-303).
 */
export class FinanceTransactionService {
  /** The fake gives locks that take nothing and keeps no totals (USG-72). */
  constructor(
    private readonly locks: Pick<
      FinanceLockRepository,
      'waitBriefly' | 'waitBrieflyAtEnd' | 'takeLock' | 'lockPayers'
    >,
    private readonly totals: Pick<MeterMovementRepository, 'addMovements'>,
  ) {}

  /**
   * Runs `body` in one transaction that holds the row of `payer`, and answers how it ended
   * (USG-44, USG-256). A body that meets another payer is rolled back and begun again, with the
   * payers found anew (USG-304).
   */
  async financeTransaction<T>(
    db: Db,
    payer: NamedPayer,
    body: Body<T>,
  ): Promise<FinanceResult<T>> {
    for (let beginning = 1; ; beginning += 1) {
      try {
        return await this.runOnce(db, payer, body);
      } catch (error) {
        if (!(error instanceof PayerNotHeld) || beginning === MAX_BEGINNINGS) {
          throw error;
        }
      }
    }
  }

  private async runOnce<T>(
    db: Db,
    payer: NamedPayer,
    body: Body<T>,
  ): Promise<FinanceResult<T>> {
    // A property, so the closure's assignment is not narrowed away at the catch.
    const progress = { finished: false };
    try {
      const value = await db.transaction(async (tx) => {
        const payers = await this.lock(tx, payer);
        const fin = FinanceLock.open(tx, payers);
        const result = await this.runUnderProof(tx, fin, body);
        await this.addToTotals(tx, fin.listMovements());
        progress.finished = true;
        return result;
      });
      return { kind: 'committed', value };
    } catch (error) {
      const failure = decideFailure(error, progress.finished);
      if (failure === undefined) {
        throw error;
      }
      return failure;
    }
  }

  /** Usage's one lock, then the payers' rows, each waited for briefly (USG-301, USG-313). */
  private async lock(tx: Tx, payer: NamedPayer): Promise<readonly string[]> {
    return await this.locks.waitBriefly(tx, async () => {
      await this.locks.takeLock(tx);
      return await this.locks.lockPayers(tx, payer);
    });
  }

  private async runUnderProof<T>(
    tx: Tx,
    fin: FinanceLock,
    body: Body<T>,
  ): Promise<T> {
    try {
      return await body(tx, fin);
    } finally {
      FinanceLock.close(fin);
    }
  }

  /** The last locks, each waited for as briefly as the first (USG-313, USG-321). */
  private async addToTotals(
    tx: Tx,
    movements: readonly Movement[],
  ): Promise<void> {
    if (movements.length > 0) {
      await this.locks.waitBrieflyAtEnd(tx, () =>
        this.totals.addMovements(tx, movements),
      );
    }
  }
}

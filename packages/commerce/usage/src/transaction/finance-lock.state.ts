import type { Tx } from '@offscreen/db';
import type { Movement } from '../allowance/meters/movement.rules.js';
import { PayerNotHeld } from './payer.errors.js';

/**
 * Proof of running inside one `financeTransaction` body, and what that body settled, which the
 * transaction adds to the totals after it (USG-321). Not constructible elsewhere.
 */
export class FinanceLock {
  #tx: Tx | undefined;
  readonly #payers: ReadonlySet<string>;
  readonly #movements: Movement[] = [];

  private constructor(tx: Tx, payers: readonly string[]) {
    this.#tx = tx;
    this.#payers = new Set(payers);
  }

  /** `payers` are the accounts whose rows the transaction holds. */
  static open(tx: Tx, payers: readonly string[]): FinanceLock {
    return new FinanceLock(tx, payers);
  }

  static close(fin: FinanceLock): void {
    fin.#tx = undefined;
  }

  /** Throws unless this is the live handle of exactly `tx`. */
  assertHolds(tx: Tx): void {
    if (this.#tx !== tx) {
      throw new Error('Usage call outside its financeTransaction');
    }
  }

  /** Throws unless the transaction holds the row of this account (USG-303). */
  assertHoldsPayer(accountId: string): void {
    if (!this.#payers.has(accountId)) {
      throw new PayerNotHeld(accountId);
    }
  }

  /** Keeps what the body settled until the totals are written; a cost of 0 moves none. */
  noteMovement(movement: Movement): void {
    if (movement.settled !== 0n) {
      this.#movements.push(movement);
    }
  }

  listMovements(): readonly Movement[] {
    return this.#movements;
  }

  /** Throws once a movement is noted: the stored totals do not have it yet (USG-307). */
  assertNothingMoved(): void {
    if (this.#movements.length > 0) {
      throw new Error(
        'a finance transaction opens an operation after it moved a total',
      );
    }
  }
}

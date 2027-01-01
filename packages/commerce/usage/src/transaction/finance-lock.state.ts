import type { Tx } from '@offscreen/db';
import { PayerNotHeld } from './payer.errors.js';

/** Proof of running inside one `financeTransaction` body. Not constructible elsewhere. */
export class FinanceLock {
  #tx: Tx | undefined;
  readonly #payers: ReadonlySet<string>;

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
}

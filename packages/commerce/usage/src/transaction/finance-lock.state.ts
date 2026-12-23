import type { Tx } from '@offscreen/db';

/** Proof of running inside one `financeTransaction` body. Not constructible elsewhere. */
export class FinanceLock {
  #tx: Tx | undefined;

  private constructor(tx: Tx) {
    this.#tx = tx;
  }

  static open(tx: Tx): FinanceLock {
    return new FinanceLock(tx);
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
}

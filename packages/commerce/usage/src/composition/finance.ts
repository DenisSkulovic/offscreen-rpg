import { lockFinance, type Db, type Tx } from '../db/queries.js';

/*
 * The one finance transaction runner and its lock handle. Usage opens the native
 * transaction, takes the finance lock first and passes a `FinanceLock` handle that
 * only works for that transaction and only while the body runs. Every standalone
 * operation and every composed form goes through `financeTransaction`, so the
 * result classification exists once.
 */

export interface Refusal {
  readonly status: 'denied';
  readonly reason: string;
}
export interface Conflict {
  readonly status: 'conflict';
}
/** The body finished but COMMIT did not acknowledge: read back, never guess. */
export interface CommitUnknown {
  readonly status: 'commitUnknown';
}

export const denied = (reason: string): Refusal => ({
  status: 'denied',
  reason,
});

/** Thrown inside a transaction body to roll back all writes with a typed result. */
export class Rollback extends Error {
  constructor(readonly outcome: Refusal | Conflict) {
    super(`transaction refused: ${outcome.status}`);
    this.name = 'Rollback';
  }
}

const hasDatabaseCode = (error: unknown): boolean => {
  for (let layer: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      return false;
    }
    const record = layer as { code?: unknown; cause?: unknown };
    if (typeof record.code === 'string') {
      return true;
    }
    layer = record.cause;
  }
  return false;
};

const CREATE = Symbol('FinanceLock.create');
type HandleState = 'active' | 'closed' | 'committed';

/** Proof that the holder is inside one finance transaction body. Not constructible elsewhere. */
export class FinanceLock {
  #tx: Tx;
  #state: HandleState = 'active';

  private constructor(secret: symbol, tx: Tx) {
    if (secret !== CREATE) {
      throw new Error('FINANCE_HANDLE_REFUSED');
    }
    this.#tx = tx;
  }

  /** Module-internal factory; the symbol is not exported. */
  static open(tx: Tx): FinanceLock {
    return new FinanceLock(CREATE, tx);
  }

  static assertActive(fin: unknown, tx: Tx): void {
    if (!(#state in Object(fin))) {
      throw new Error('FINANCE_HANDLE_REFUSED');
    }
    const handle = fin as FinanceLock;
    if (handle.#state !== 'active' || handle.#tx !== tx) {
      throw new Error('FINANCE_HANDLE_REFUSED');
    }
  }

  static close(fin: FinanceLock): void {
    if (fin.#state === 'active') {
      fin.#state = 'closed';
    }
  }

  static markCommitted(fin: FinanceLock): void {
    if (fin.#state === 'closed') {
      fin.#state = 'committed';
    }
  }

  static isCommitted(fin: unknown): boolean {
    return #state in Object(fin) && (fin as FinanceLock).#state === 'committed';
  }
}

/** Throws `FINANCE_HANDLE_REFUSED` unless `fin` is the active handle of exactly `tx`. */
export const assertActive = (fin: unknown, tx: Tx): void => {
  FinanceLock.assertActive(fin, tx);
};

export type FinanceResult<T> =
  | { readonly status: 'committed'; readonly value: T }
  | Refusal
  | Conflict
  | CommitUnknown;

/**
 * Run one native transaction under the finance lock. After the body finished, a
 * rejection is an unknown commit outcome. Before that, a database failure (lock or
 * statement timeout, serialization, connection loss) denies the safe current
 * transition; a typed `Rollback` returns its outcome; anything else is a defect
 * and propagates after rollback.
 */
export async function financeTransaction<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<FinanceResult<T>> {
  let finished = false;
  let handle: FinanceLock | undefined;
  try {
    const value = await db.transaction(async (tx) => {
      const fin = FinanceLock.open(tx);
      handle = fin;
      try {
        await lockFinance(tx);
        const result = await body(tx, fin);
        finished = true;
        return result;
      } finally {
        FinanceLock.close(fin);
      }
    });
    if (handle !== undefined) {
      FinanceLock.markCommitted(handle);
    }
    return { status: 'committed', value };
  } catch (error) {
    if (error instanceof Rollback) {
      return error.outcome;
    }
    if (finished) {
      return { status: 'commitUnknown' };
    }
    if (hasDatabaseCode(error)) {
      return denied('transaction_failed');
    }
    throw error;
  }
}

/**
 * The committed value, or the typed failure. Standalone operations use this to
 * keep their exact current result unions.
 */
export function committedValue<T, F extends { readonly status: string }>(
  result: FinanceResult<T>,
): T | F {
  return result.status === 'committed'
    ? result.value
    : (result as unknown as F);
}

/**
 * One finance transaction whose failures join the caller's own result union. The
 * runtime observation path and the operator and allowance commands use it.
 */
export async function runTransaction<T extends { readonly status: string }>(
  db: Db,
  work: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T | Refusal | Conflict | CommitUnknown> {
  return committedValue<T, Refusal | Conflict | CommitUnknown>(
    await financeTransaction(db, work),
  );
}

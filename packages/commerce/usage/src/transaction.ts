import { sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';

/*
 * The one transaction runner for every change to money. It takes Usage's lock first, so
 * changes are serialized and a total read under the lock stays true until commit. The
 * `FinanceLock` handle proves to every Usage function that it runs inside that body.
 */

/** Usage's advisory lock key; one lock for all of Usage's changes. */
const LOCK_KEY = 714092631;
/**
 * How long to wait for the lock before refusing with `busy`: the policy of USG-48
 * (REQUIREMENTS.md). Export it if a consumer must reason about the same wait.
 */
const LOCK_WAIT = '1s';

/** Every reason a Usage call refuses with. */
export const DENY_REASONS = [
  'invalid_input',
  'busy',
  'transaction_failed',
  'payer_missing',
  'frozen',
  'account_missing',
  'version_mismatch',
  'limit_bound',
  'account_limit_exceeded',
  'platform_limit_exceeded',
  'operation_missing',
  'operation_closed',
  'operation_expired',
  'execution_mismatch',
  'envelope_exceeded',
  'route_mismatch',
  'attempts_exhausted',
  'reservation_mismatch',
  'attempt_missing',
  'not_authorized',
  'not_settled',
  'evidence_required',
  'flag_missing',
] as const;
export type DenyReason = (typeof DENY_REASONS)[number];

/** A refusal; nothing was written. */
export interface Refusal {
  readonly status: 'denied';
  readonly reason: DenyReason;
}
export interface Conflict {
  readonly status: 'conflict';
}
/** The body finished but the commit was not acknowledged: read back, never guess. */
export interface CommitUnknown {
  readonly status: 'commitUnknown';
}

export const denied = (reason: DenyReason): Refusal => ({
  status: 'denied',
  reason,
});
export const conflict: Conflict = { status: 'conflict' };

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

  holds(tx: Tx): boolean {
    return this.#tx === tx;
  }
}

/** Throws unless `fin` is the live handle of exactly `tx`. */
export function assertActive(fin: FinanceLock, tx: Tx): void {
  if (!fin.holds(tx)) {
    throw new Error('Usage call outside its financeTransaction');
  }
}

export type FinanceResult<T> =
  | { readonly status: 'committed'; readonly value: T }
  | Refusal
  | Conflict
  | CommitUnknown;

/**
 * The SQLSTATE of a database failure: a five-character `code` on an error that also has
 * the driver's `severity`, on the error or its `cause` chain. The driver's class is not
 * tested, because duplicate copies of the driver would defeat `instanceof`.
 */
const databaseCode = (error: unknown): string | undefined => {
  for (let layer = error, depth = 0; depth < 4; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      return undefined;
    }
    const { code, severity, cause } = layer as {
      code?: unknown;
      severity?: unknown;
      cause?: unknown;
    };
    if (
      typeof code === 'string' &&
      code.length === 5 &&
      typeof severity === 'string'
    ) {
      return code;
    }
    layer = cause;
  }
  return undefined;
};

/** Takes Usage's lock for the transaction, waiting at most `LOCK_WAIT`. */
async function takeLock(tx: Tx): Promise<void> {
  const { rows } = await tx.execute<{ previous: string | undefined }>(
    sql`select current_setting('lock_timeout') as previous, set_config('lock_timeout', ${LOCK_WAIT}, true)`,
  );
  const previous = rows[0]?.previous;
  if (previous === undefined) {
    throw new Error('the lock timeout setting was not read');
  }
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
  await tx.execute(sql`select set_config('lock_timeout', ${previous}, true)`);
}

/**
 * Runs `body` in one transaction under Usage's lock. A
 * lock wait over `LOCK_WAIT` is `busy`; another database failure before the body finished,
 * including a lock timeout inside the body, is `transaction_failed`; any failure after it finished is `commitUnknown`. Anything else
 * is a defect and propagates.
 */
export const financeTransaction = <T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<FinanceResult<T>> => financeTransactionUnder(takeLock, db, body);

/** `financeTransaction` under the lock `lock` takes: Usage's own, or none for its fake (USG-72). */
export async function financeTransactionUnder<T>(
  lock: (tx: Tx) => Promise<void>,
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<FinanceResult<T>> {
  // A property, so the closure's assignment is not narrowed away at the catch.
  const progress = { locked: false, finished: false };
  try {
    const value = await db.transaction(async (tx) => {
      await lock(tx);
      progress.locked = true;
      const fin = FinanceLock.open(tx);
      try {
        const result = await body(tx, fin);
        progress.finished = true;
        return result;
      } finally {
        FinanceLock.close(fin);
      }
    });
    return { status: 'committed', value };
  } catch (error) {
    if (progress.finished) {
      return { status: 'commitUnknown' };
    }
    const code = databaseCode(error);
    if (code === '55P03' && !progress.locked) {
      return denied('busy');
    }
    if (code !== undefined) {
      return denied('transaction_failed');
    }
    throw error;
  }
}

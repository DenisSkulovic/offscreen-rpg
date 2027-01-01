import type { DatabaseFailure } from '@offscreen/db';

/** Every code a Usage call refuses with. */
export type RefusalCode =
  | 'invalid_input'
  | 'busy'
  | 'transaction_failed'
  | 'payer_missing'
  | 'frozen'
  | 'account_missing'
  | 'version_mismatch'
  | 'limit_bound'
  | 'account_limit_exceeded'
  | 'platform_limit_exceeded'
  | 'too_many_open'
  | 'operation_missing'
  | 'operation_closed'
  | 'operation_expired'
  | 'execution_mismatch'
  | 'envelope_exceeded'
  | 'route_mismatch'
  | 'attempts_exhausted'
  | 'reservation_mismatch'
  | 'attempt_missing'
  | 'not_authorized'
  | 'not_settled';

/** The locks that Usage waits for. */
export type LockName =
  | 'usage'
  | 'payers'
  | 'freeze'
  | 'platform_limits'
  | 'account_limits'
  | 'totals';

/** A refusal; nothing was written. */
export interface Refusal {
  readonly kind: 'refused';
  readonly code: RefusalCode;
  /** What made a transaction `transaction_failed`, without any text of the error (USG-257). */
  readonly failure?: DatabaseFailure;
  /** Which lock a `busy` transaction waited for (USG-313). */
  readonly lock?: LockName;
}

/** The key, the identity or the outcome was used before with other facts. */
export interface Conflict {
  readonly kind: 'conflict';
}

/** The body finished but the commit was not acknowledged: read back, never guess (USG-256). */
export interface CommitUnknown {
  readonly kind: 'commit_unknown';
}

export type FinanceResult<T> =
  | { readonly kind: 'committed'; readonly value: T }
  | Refusal
  | Conflict
  | CommitUnknown;

export const conflict: Conflict = { kind: 'conflict' };

export function refused(code: RefusalCode): Refusal {
  return { kind: 'refused', code };
}

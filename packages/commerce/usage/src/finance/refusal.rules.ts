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

export type FinanceResult<T> =
  | { readonly status: 'committed'; readonly value: T }
  | Refusal
  | Conflict
  | CommitUnknown;

export const denied = (reason: DenyReason): Refusal => ({
  status: 'denied',
  reason,
});
export const conflict: Conflict = { status: 'conflict' };

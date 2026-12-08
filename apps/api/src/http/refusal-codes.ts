import type { AdmissionRefusalCode } from '@offscreen/story-play/commands';

/**
 * The one closed table of public refusal codes and their HTTP status (FSX §4.1).
 * A Change that adds a refusal adds its code here; `RefusalError` accepts nothing else.
 */
export const REFUSAL_STATUS = {
  invalid_request: 400,
  web_owner_malformed: 400,
  unauthenticated: 401,
  insufficient_allowance: 402,
  forbidden: 403,
  inspection_not_permitted: 403,
  hold_not_permitted: 403,
  invalid_origin: 403,
  not_available: 404,
  // Never sent: an `AuditUnavailable` is concealed as `not_available`.
  audit_unavailable: 404,
  launch_unknown: 404,
  launch_not_admitted: 404,
  command_not_admitted: 404,
  operation_conflict: 409,
  selection_stale: 409,
  decision_superseded: 409,
  not_initialized: 409,
  quote_expired: 409,
  retry_not_eligible: 409,
  quote_invalid: 409,
  web_owner_changed: 409,
  allowance_revision_mismatch: 409,
  allowance_command_conflict: 409,
  allowance_unavailable: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  premise_too_long: 422,
  too_many_references: 422,
  unsupported_customization: 422,
  conflicting_setting: 422,
  invalid_selection: 422,
  copy_first: 422,
  web_owner_required: 428,
  rate_limited: 429,
  internal_error: 500,
  unavailable: 503,
  outcome_unknown: 503,
  content_unavailable: 503,
  content_busy: 503,
  default_profile_unavailable: 503,
} as const satisfies Record<string, number>;

export type RefusalCode = keyof typeof REFUSAL_STATUS;

/** Seconds for `Retry-After`; only these codes carry the header. */
export const RETRY_AFTER_SECONDS: Partial<Record<RefusalCode, number>> = {
  content_busy: 1,
};

export function isRefusalCode(value: unknown): value is RefusalCode {
  return typeof value === 'string' && Object.hasOwn(REFUSAL_STATUS, value);
}

/** What a controller throws for an expected refusal; the global filter renders it. */
export class RefusalError extends Error {
  constructor(
    readonly code: RefusalCode,
    /** Sent only with `launch_unknown` (FSX §5.1). */
    readonly certainAfter?: string,
  ) {
    super(code);
    this.name = 'RefusalError';
  }
}

/** A stored body that could not be read, as the public refusal. */
export function contentRefusal(
  outcome: 'erased' | 'corrupt' | 'busy',
): RefusalError {
  return new RefusalError(
    outcome === 'busy' ? 'content_busy' : 'content_unavailable',
  );
}

/**
 * The public code of every composer refusal. Funding refusals are raised before any write, so
 * they are the definitive `forbidden` without naming the funding configuration. A failed
 * transaction proves nothing (a duplicate may have committed): "check status".
 */
const COMPOSER_REFUSALS = {
  invalid_input: 'invalid_request',
  invalid_selection: 'invalid_selection',
  premise_too_long: 'premise_too_long',
  too_many_references: 'too_many_references',
  copy_first: 'copy_first',
  selection_stale: 'selection_stale',
  default_profile_unavailable: 'default_profile_unavailable',
  not_available: 'not_available',
  operation_conflict: 'operation_conflict',
  retry_not_eligible: 'retry_not_eligible',
  quote_invalid: 'quote_invalid',
  quote_expired: 'quote_expired',
  stale_head: 'decision_superseded',
  slot_taken: 'decision_superseded',
  option_not_offered: 'decision_superseded',
  opening_not_held: 'decision_superseded',
  wrong_head: 'not_initialized',
  hold_not_permitted: 'hold_not_permitted',
  inspection_not_permitted: 'inspection_not_permitted',
  insufficient_allowance: 'insufficient_allowance',
  transaction_failed: 'outcome_unknown',
  account_unavailable: 'forbidden',
  operation_missing: 'forbidden',
  operation_closed: 'forbidden',
  operation_expired: 'forbidden',
  operation_integrity: 'forbidden',
  authority_refused: 'forbidden',
  authority_drift: 'forbidden',
  authority_expired: 'forbidden',
  lane_missing: 'forbidden',
  lane_not_synthetic: 'forbidden',
  lane_not_live_enabled: 'forbidden',
  lane_transport_mismatch: 'forbidden',
  live_permission_association_required: 'forbidden',
  live_permission_association_forbidden: 'forbidden',
  live_permission_association_mismatch: 'forbidden',
  live_permission_consumed: 'forbidden',
  live_permission_opening_consumed: 'forbidden',
  live_permission_opening_unavailable: 'forbidden',
  live_permission_initialization_uncleared: 'forbidden',
  live_price_digest_mismatch: 'forbidden',
  live_spending_authority_missing: 'forbidden',
  live_permission_mismatch: 'forbidden',
  live_permission_missing: 'forbidden',
  live_sponsorship_mismatch: 'forbidden',
  live_opening_policy_required: 'forbidden',
  live_purpose_not_permitted: 'forbidden',
  live_cap_exceeded: 'forbidden',
  live_dispatch_cap_exceeded: 'forbidden',
  live_permission_expired: 'forbidden',
  live_permission_forbidden: 'forbidden',
  lane_active_operation: 'forbidden',
  route_not_approved: 'forbidden',
  unresolved_effect: 'forbidden',
  unacknowledged_hold: 'forbidden',
  resume_required: 'forbidden',
  policy_drift: 'forbidden',
  story_policy_cutover: 'forbidden',
  missing_scope: 'forbidden',
  unexpected_scope: 'forbidden',
  snapshot_missing: 'forbidden',
  too_many_rules: 'forbidden',
  mandatory_rule_missing: 'forbidden',
  rule_headroom: 'forbidden',
  binding_mismatch: 'forbidden',
  quote_mismatch: 'forbidden',
  deadline_invalid: 'forbidden',
  cap_exceeded: 'forbidden',
  dispatch_limit: 'forbidden',
  not_owner: 'forbidden',
  run_unbound: 'forbidden',
  run_mismatch: 'forbidden',
} as const satisfies Record<AdmissionRefusalCode, RefusalCode>;

/** A composer code this table does not know proves nothing about admission. */
export function composerRefusal(code: string): RefusalError {
  return new RefusalError(
    Object.hasOwn(COMPOSER_REFUSALS, code)
      ? COMPOSER_REFUSALS[code as AdmissionRefusalCode]
      : 'outcome_unknown',
  );
}

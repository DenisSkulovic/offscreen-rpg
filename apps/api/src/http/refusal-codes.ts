/**
 * The one closed table of public refusal codes and their HTTP status (FSX §4.1).
 * A Change that adds a refusal adds its code here; `RefusalError` accepts nothing else.
 */
export const REFUSAL_STATUS = {
  invalid_request: 400,
  web_owner_malformed: 400,
  unauthenticated: 401,
  forbidden: 403,
  inspection_not_permitted: 403,
  hold_not_permitted: 403,
  invalid_origin: 403,
  // Billing's refusals (API-76, API-77).
  invalid_signature: 400,
  livemode_refused: 400,
  already_subscribed: 409,
  no_customer: 409,
  billing_failed: 502,
  retry_later: 503,
  not_available: 404,
  allowance_revision_mismatch: 409,
  allowance_command_conflict: 409,
  allowance_unavailable: 409,
  // Story Play's refusals (E1 HTTP contract); `not_found` is the story's one concealed absence.
  invalid_input: 400,
  allowance_used_up: 402,
  live_writing_unavailable: 403,
  not_found: 404,
  start_conflict: 409,
  already_chosen: 409,
  out_of_date: 409,
  maximum_changed: 409,
  not_retryable: 409,
  outcome_uncertain: 409,
  profile_unavailable: 422,
  experience_unavailable: 422,
  customization_not_offered: 422,
  mode_unavailable: 422,
  inspection_unavailable: 422,
  not_offered: 422,
  writing_unavailable: 503,
  writer_busy: 503,
  web_owner_changed: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  web_owner_required: 428,
  rate_limited: 429,
  internal_error: 500,
  unavailable: 503,
  outcome_unknown: 503,
  content_unavailable: 503,
  content_busy: 503,
} as const satisfies Record<string, number>;

export type RefusalCode = keyof typeof REFUSAL_STATUS;

/** Seconds for `Retry-After`; only these codes carry the header. */
export const RETRY_AFTER_SECONDS: Partial<Record<RefusalCode, number>> = {
  content_busy: 1,
  writer_busy: 5,
  retry_later: 5,
  // A stream refused at Story Play's stream limit; a limiter sets its own exact wait.
  rate_limited: 5,
};

export function isRefusalCode(value: unknown): value is RefusalCode {
  return typeof value === 'string' && Object.hasOwn(REFUSAL_STATUS, value);
}

/** What a controller throws for an expected refusal; the global filter renders it. */
export class RefusalError extends Error {
  constructor(
    readonly code: RefusalCode,
    /** `maximum` (maximum_changed), the only field a refusal adds. */
    readonly extra?: { readonly maximum?: string },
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

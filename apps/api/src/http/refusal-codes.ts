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
  invalid_origin: 403,
  not_available: 404,
  launch_unknown: 404,
  launch_not_admitted: 404,
  operation_conflict: 409,
  selection_stale: 409,
  decision_superseded: 409,
  not_initialized: 409,
  quote_expired: 409,
  retry_not_eligible: 409,
  web_owner_changed: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  premise_too_long: 422,
  too_many_references: 422,
  unsupported_customization: 422,
  conflicting_setting: 422,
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
};

export function isRefusalCode(value: unknown): value is RefusalCode {
  return typeof value === 'string' && Object.hasOwn(REFUSAL_STATUS, value);
}

/** What a controller throws for an expected refusal; the global filter renders it. */
export class RefusalError extends Error {
  constructor(readonly code: RefusalCode) {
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

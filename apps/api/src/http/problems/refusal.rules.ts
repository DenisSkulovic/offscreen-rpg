import { STORY_PLAY_REFUSAL_STATUS } from '@offscreen/story-play/schemas';

/**
 * The one closed table of public refusal codes and their HTTP status (API-41).
 * A new refusal is added there, then here; `RefusalError` accepts nothing else.
 */
export const REFUSAL_STATUS = {
  web_owner_malformed: 400,
  unauthenticated: 401,
  forbidden: 403,
  invalid_origin: 403,
  // Billing's refusals (API-76, API-77).
  invalid_signature: 400,
  livemode_refused: 400,
  // A closed account past its time (API-132).
  restore_expired: 409,
  already_subscribed: 409,
  no_customer: 409,
  // No `Retry-After`: the order can take minutes.
  membership_ending: 409,
  billing_failed: 502,
  retry_later: 503,
  not_available: 404,
  allowance_revision_mismatch: 409,
  allowance_command_conflict: 409,
  allowance_unavailable: 409,
  freeze_revision_mismatch: 409,
  freeze_command_conflict: 409,
  // Story Play publishes its own (SP-39), `invalid_request` among them; `not_found` is the story's one concealed absence.
  ...STORY_PLAY_REFUSAL_STATUS,
  web_owner_changed: 409,
  body_too_large: 413,
  unsupported_media_type: 415,
  web_owner_required: 428,
  rate_limited: 429,
  internal_error: 500,
  unavailable: 503,
  outcome_unknown: 503,
  content_busy: 503,
} as const satisfies Record<string, number>;

export type RefusalCode = keyof typeof REFUSAL_STATUS;

/** Seconds for `Retry-After`; only these codes carry the header. */
export const RETRY_AFTER_SECONDS: Partial<Record<RefusalCode, number>> = {
  content_busy: 1,
  retry_later: 5,
  // A stream refused at Story Play's stream limit; a limiter sets its own exact wait.
  rate_limited: 5,
};

export function isRefusalCode(value: unknown): value is RefusalCode {
  return typeof value === 'string' && Object.hasOwn(REFUSAL_STATUS, value);
}

/** AuthN's refusals of a sign-out for its tag, under the codes of every other route (API-100). */
const SIGN_OUT_TAG_CODES: Partial<Record<string, RefusalCode>> = {
  OWNER_TAG_MISSING: 'web_owner_required',
  OWNER_TAG_MALFORMED: 'web_owner_malformed',
  OWNER_TAG_CHANGED: 'web_owner_changed',
};

export function signOutTagRefusal(code: unknown): RefusalCode | undefined {
  return typeof code === 'string' && Object.hasOwn(SIGN_OUT_TAG_CODES, code)
    ? SIGN_OUT_TAG_CODES[code]
    : undefined;
}

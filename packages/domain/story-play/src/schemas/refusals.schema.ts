/** The refusals that prove the refused command started nothing (SP-272), each with its HTTP status. */
export const PROVING_STATUS = {
  invalid_request: 400,
  allowance_used_up: 402,
  // Only for a command sent for the first time: a start, choice or retry sent
  // again may have been admitted before its participant lost the story.
  not_found: 404,
  already_chosen: 409,
  out_of_date: 409,
  not_retryable: 409,
  being_written: 409,
  decision_open: 409,
  setup_too_large: 409,
  steps_running: 409,
  pictures_running: 409,
  profile_unavailable: 422,
  mode_unavailable: 422,
  inspection_unavailable: 422,
  not_offered: 422,
  starter_unavailable: 422,
  writing_unavailable: 503,
  writing_paused: 503,
} as const;

/** The refusals that do not prove it: the client key may already belong to a start. */
const UNPROVING_STATUS = { start_conflict: 409 } as const;

/** The closed set of refusal codes a Story Play command answers with (SP-39). */
export const STORY_PLAY_REFUSAL_STATUS = {
  ...PROVING_STATUS,
  ...UNPROVING_STATUS,
} as const;

export type RefusalCode = keyof typeof STORY_PLAY_REFUSAL_STATUS;
export type PreAdmissionRefusal = keyof typeof PROVING_STATUS;

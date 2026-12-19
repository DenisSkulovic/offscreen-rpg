/** The closed set of refusal codes a Story Play command answers with (SP-39). */
export const STORY_PLAY_REFUSALS = [
  'invalid_input',
  'not_found',
  'profile_unavailable',
  'experience_unavailable',
  'customization_not_offered',
  'start_conflict',
  'mode_unavailable',
  'inspection_unavailable',
  'already_chosen',
  'out_of_date',
  'not_offered',
  'maximum_changed',
  'live_writing_unavailable',
  'daily_steps_used_up',
  'allowance_used_up',
  'writing_unavailable',
  'writer_busy',
  'not_retryable',
  'outcome_uncertain',
] as const;
export type RefusalCode = (typeof STORY_PLAY_REFUSALS)[number];

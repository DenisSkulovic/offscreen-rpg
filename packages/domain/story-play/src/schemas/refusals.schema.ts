import { z } from 'zod';

/** The closed set of refusal codes a Story Play command answers with (SP-39). */
export const STORY_PLAY_REFUSALS = [
  'invalid_request',
  'not_found',
  'profile_unavailable',
  'start_conflict',
  'mode_unavailable',
  'inspection_unavailable',
  'already_chosen',
  'out_of_date',
  'not_offered',
  'maximum_changed',
  'allowance_used_up',
  'writing_unavailable',
  'writing_paused',
  'not_retryable',
] as const;
export type RefusalCode = (typeof STORY_PLAY_REFUSALS)[number];

/**
 * The refusals that prove the refused command started nothing (SP-39). `start_conflict` does not:
 * its client key may already belong to a start.
 */
export const preAdmissionRefusalSchema = z
  .enum(STORY_PLAY_REFUSALS)
  .exclude(['start_conflict']);
export type PreAdmissionRefusal = z.infer<typeof preAdmissionRefusalSchema>;

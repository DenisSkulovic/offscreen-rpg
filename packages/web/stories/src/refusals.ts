import { ApiError } from '@offscreen/web-http';
import type { StartOutcome } from './start.types';

/**
 * Refusals the API publishes as made before any admission, each with its canonical status
 * (the HTTP contract). `start_conflict` is not: the start may exist.
 */
const PRE_ADMISSION_STATUS: ReadonlyMap<string, number> = new Map([
  ['invalid_request', 400],
  ['allowance_used_up', 402],
  ['not_found', 404],
  ['maximum_changed', 409],
  ['not_retryable', 409],
  ['profile_unavailable', 422],
  ['mode_unavailable', 422],
  ['inspection_unavailable', 422],
  ['not_offered', 422],
  ['writing_unavailable', 503],
  ['writing_paused', 503],
]);

export function isPreAdmissionRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    PRE_ADMISSION_STATUS.get(error.code) === error.status
  );
}

/** What a pre-admission refusal tells the participant. */
export function refusedOutcome(error: ApiError): StartOutcome {
  const { maximum } = error.problem ?? {};
  return {
    refused: error.code,
    ...(typeof maximum === 'string' && { maximum }),
  };
}

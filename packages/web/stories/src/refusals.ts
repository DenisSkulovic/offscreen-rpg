import {
  type PreAdmissionRefusal,
  provesNothingStarted,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import type { StartOutcome } from './start.types';

type RefusedError = ApiError & { readonly code: PreAdmissionRefusal };

/** Whether this failure proves that the command started nothing. */
export const isPreAdmissionRefusal = (error: unknown): error is RefusedError =>
  error instanceof ApiError && provesNothingStarted(error);

/**
 * Whether a start was refused before admission. `not_found` does not prove it of a start sent
 * again: it may have been admitted before the participant lost access to its story (STW-21).
 */
export const isStartRefusal = (
  error: unknown,
  resent: boolean,
): error is RefusedError =>
  isPreAdmissionRefusal(error) && !(resent && error.code === 'not_found');

/** What a pre-admission refusal tells the participant. */
export function refusedOutcome(error: RefusedError): StartOutcome {
  const { maximum } = error.problem ?? {};
  return {
    refused: error.code,
    ...(typeof maximum === 'string' && { maximum }),
  };
}

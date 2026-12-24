import { ApiError } from '@offscreen/web-http';
import {
  type PreAdmissionRefusal,
  preAdmissionRefusalSchema,
} from '@offscreen/story-play/schemas';
import type { StartOutcome } from './start.types';

/** The HTTP status of each refusal that proves the command started nothing (API-41). */
const PRE_ADMISSION_STATUS: Readonly<Record<PreAdmissionRefusal, number>> = {
  invalid_request: 400,
  allowance_used_up: 402,
  not_found: 404,
  already_chosen: 409,
  out_of_date: 409,
  maximum_changed: 409,
  not_retryable: 409,
  profile_unavailable: 422,
  mode_unavailable: 422,
  inspection_unavailable: 422,
  not_offered: 422,
  writing_unavailable: 503,
  writing_paused: 503,
};

type RefusedError = ApiError & { readonly code: PreAdmissionRefusal };

/** Whether this failure proves that the command started nothing: a published code at its status. */
export function isPreAdmissionRefusal(error: unknown): error is RefusedError {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const code = preAdmissionRefusalSchema.safeParse(error.code);
  return code.success && PRE_ADMISSION_STATUS[code.data] === error.status;
}

/** What a pre-admission refusal tells the participant. */
export function refusedOutcome(error: RefusedError): StartOutcome {
  const { maximum } = error.problem ?? {};
  return {
    refused: error.code,
    ...(typeof maximum === 'string' && { maximum }),
  };
}

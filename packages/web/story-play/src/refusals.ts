import {
  type PreAdmissionRefusal,
  preAdmissionRefusalSchema,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';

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
export function isDefinitive(error: unknown): error is RefusedError {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const code = preAdmissionRefusalSchema.safeParse(error.code);
  return code.success && PRE_ADMISSION_STATUS[code.data] === error.status;
}

export type NoticeCode =
  | 'maximumChanged'
  | 'allowanceUsedUp'
  | 'writerUnavailable'
  | 'writingPaused'
  | 'movedOn'
  | 'refused'
  | 'storageUnavailable'
  | 'stillUnknown';

const NOTICE_OF_CODE: Readonly<Record<PreAdmissionRefusal, NoticeCode>> = {
  maximum_changed: 'maximumChanged',
  allowance_used_up: 'allowanceUsedUp',
  writing_unavailable: 'writerUnavailable',
  writing_paused: 'writingPaused',
  already_chosen: 'movedOn',
  out_of_date: 'movedOn',
  not_retryable: 'movedOn',
  not_found: 'movedOn',
  invalid_request: 'refused',
  not_offered: 'refused',
  mode_unavailable: 'refused',
  profile_unavailable: 'refused',
  inspection_unavailable: 'refused',
};

export const refusalNotice = ({ code }: RefusedError): NoticeCode =>
  NOTICE_OF_CODE[code];

/** The story, or a passage of it, is refused or missing. */
export const isStoryRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

import {
  type PreAdmissionRefusal,
  provesNothingStarted,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';

type RefusedError = ApiError & { readonly code: PreAdmissionRefusal };

/**
 * Whether this failure proves that the command started nothing. `not_found` does not prove it of
 * one sent again: it may have been admitted before the participant lost the story (SPW-59).
 */
export const isDefinitive = (
  error: unknown,
  resent = false,
): error is RefusedError =>
  error instanceof ApiError &&
  provesNothingStarted(error) &&
  !(resent && error.code === 'not_found');

export type NoticeCode =
  | 'allowanceUsedUp'
  | 'writerUnavailable'
  | 'writingPaused'
  | 'stepsRunning'
  | 'picturesRunning'
  | 'movedOn'
  | 'beingWritten'
  | 'decisionOpen'
  | 'refused'
  | 'storageUnavailable'
  | 'stillUnknown';

const NOTICE_OF_CODE: Readonly<Record<PreAdmissionRefusal, NoticeCode>> = {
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
  being_written: 'beingWritten',
  decision_open: 'decisionOpen',
  setup_too_large: 'refused',
  steps_running: 'stepsRunning',
  pictures_running: 'picturesRunning',
  starter_unavailable: 'refused',
};

export const refusalNotice = ({ code }: RefusedError): NoticeCode =>
  NOTICE_OF_CODE[code];

/** The story, or a passage of it, is refused or missing. */
export const isStoryRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

import { ApiError } from '@offscreen/web-http';

/**
 * Refusals the API publishes as made before any admission, each with its canonical status
 * (the HTTP contract).
 */
const PRE_ADMISSION_STATUS: ReadonlyMap<string, number> = new Map([
  ['invalid_request', 400],
  ['allowance_used_up', 402],
  ['not_found', 404],
  ['already_chosen', 409],
  ['out_of_date', 409],
  ['maximum_changed', 409],
  ['not_retryable', 409],
  ['not_offered', 422],
  ['writing_unavailable', 503],
  ['writing_paused', 503],
]);

export const isDefinitive = (error: unknown): error is ApiError =>
  error instanceof ApiError &&
  PRE_ADMISSION_STATUS.get(error.code) === error.status;

export type NoticeCode =
  | 'maximumChanged'
  | 'allowanceUsedUp'
  | 'writerUnavailable'
  | 'writingPaused'
  | 'movedOn'
  | 'refused'
  | 'storageUnavailable'
  | 'stillUnknown';

/** What the screen says after a command; `maximum` is only what the server sent. */
export interface CommandNotice {
  code: NoticeCode;
  maximum?: string;
}

const NOTICE_OF_CODE: Record<string, NoticeCode> = {
  maximum_changed: 'maximumChanged',
  allowance_used_up: 'allowanceUsedUp',
  writing_unavailable: 'writerUnavailable',
  writing_paused: 'writingPaused',
  already_chosen: 'movedOn',
  out_of_date: 'movedOn',
  not_retryable: 'movedOn',
  not_found: 'movedOn',
};

/** The refusal's notice, carrying only the maximum the server sent. */
export function refusalNotice({ code, problem }: ApiError): CommandNotice {
  const { maximum } = problem ?? {};
  return {
    code: NOTICE_OF_CODE[code] ?? 'refused',
    ...(code === 'maximum_changed' &&
      typeof maximum === 'string' && { maximum }),
  };
}

/** The story, or a passage of it, is refused or missing. */
export const isStoryRefusal = (error: unknown) =>
  error instanceof ApiError && error.status === 404;

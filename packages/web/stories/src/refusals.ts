import {
  type PreAdmissionRefusal,
  provesNothingStarted,
} from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import type { RefusedStart, StartOutcome } from './start.types';

type RefusedError = ApiError & { readonly code: PreAdmissionRefusal };

/** Whether this failure proves that the command started nothing. */
const isPreAdmissionRefusal = (error: unknown): error is RefusedError =>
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

/** What a pre-admission refusal of a start leaves to say. */
export function refusedOutcome(error: RefusedError): RefusedStart {
  return { refused: error.code };
}

/** What was asked for is gone, or no longer the participant's to see (STW-68). */
export const isNotAvailable = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'not_available';

const REFUSED = 'This could not be started. Nothing was started.';

const PAUSED = 'Writing is paused for now.';
const UNAVAILABLE = 'Writing is unavailable right now.';
const STEPS_RUNNING =
  'Three passages are already being written. Wait until one of them is finished.';

/** What New Story says while the start offer is refused for money or for too much at once, before anything is sent (STW-142). */
const OFFER_REFUSALS = {
  // Each way out is true for every cause of its reason (STW-145).
  allowance_used_up:
    'Your allowance is not enough to start a story. Only the operator of Storyhand can raise it.',
  writing_unavailable: `${UNAVAILABLE} Try again later.`,
  writing_paused: `${PAUSED} You can begin after the pause is lifted.`,
  steps_running: STEPS_RUNNING,
} as const satisfies Partial<Record<PreAdmissionRefusal, string>>;

export type OfferRefusal = keyof typeof OFFER_REFUSALS;

const isOfferRefusal = (code: unknown): code is OfferRefusal =>
  typeof code === 'string' && Object.hasOwn(OFFER_REFUSALS, code);

/** The reason a read of the start offer was refused for; null for any other failure. */
export const readOfferRefusal = (error: unknown): OfferRefusal | null =>
  error instanceof ApiError && isOfferRefusal(error.code) ? error.code : null;

export const offerProblem = (refusal: OfferRefusal): string =>
  OFFER_REFUSALS[refusal];

/** What a failed read of the start offer can say: only an answer about the mode is known (STW-144). */
export const offerFailure = (error: unknown): string =>
  error instanceof ApiError && error.code === 'mode_unavailable'
    ? 'A story cannot be started right now.'
    : 'It could not be checked whether a story can be started.';

const REFUSALS: Readonly<Record<PreAdmissionRefusal, string>> = {
  allowance_used_up:
    'Your allowance is not enough for this. Nothing was started.',
  writing_unavailable: `${UNAVAILABLE} Nothing was started. Try again soon.`,
  writing_paused: `${PAUSED} Nothing was started.`,
  profile_unavailable:
    'That Storyteller is unavailable. Nothing was started. Choose another.',
  invalid_request:
    'Your Story Prompt or choices could not be accepted. Nothing was started.',
  mode_unavailable: REFUSED,
  // A start is never refused with these.
  not_found: REFUSED,
  inspection_unavailable: REFUSED,
  already_chosen: REFUSED,
  out_of_date: REFUSED,
  not_offered: REFUSED,
  not_retryable: REFUSED,
  being_written: REFUSED,
  decision_open: REFUSED,
  pictures_running: REFUSED,
  steps_running: `${STEPS_RUNNING} Nothing was started.`,
  setup_too_large:
    'That setup is too large for this Storyteller. Nothing was started. Choose another Storyteller or remove the setup.',
  starter_unavailable:
    'That setup is no longer offered. Nothing was started. Remove it or pick another starter.',
};

/** Why the last start did not go; an unknown one is shown apart, as unresolved. */
export function startProblem(outcome: StartOutcome | null): string | null {
  if (outcome === 'storage_unavailable') {
    return 'This browser cannot keep a record of the start, so nothing was sent. Allow site storage and try again.';
  }
  if (outcome === 'not_found') {
    return 'The server has no record of that start yet. It may still arrive, or it may never have arrived.';
  }
  return typeof outcome === 'object' && outcome && 'refused' in outcome
    ? REFUSALS[outcome.refused]
    : null;
}

type RetriedStep = 'setup' | 'opening';

/** What a refused retry says, where the reason has a next step of its own (STW-80, STW-98). */
const RETRY_REFUSALS: Readonly<
  Partial<Record<PreAdmissionRefusal, (step: RetriedStep) => string>>
> = {
  allowance_used_up: (step) =>
    `Your allowance is not enough to write this ${step}. Nothing was started. Retry the ${step} when your allowance can cover it.`,
  writing_paused: (step) =>
    `Writing is paused for now. Nothing was started. Retry the ${step} after the pause is lifted.`,
  writing_unavailable: (step) =>
    `Writing is unavailable right now. Nothing was started. Retry the ${step} soon.`,
  steps_running: () => `${STEPS_RUNNING} Nothing was started.`,
};

/** Only a refusal made before admission proves that the retry started nothing (STW-78). */
export function retryProblem(error: unknown, step: RetriedStep): string {
  if (!isPreAdmissionRefusal(error)) {
    return 'It is not yet known whether your retry was received. Retrying again cannot start it twice.';
  }
  return (
    RETRY_REFUSALS[error.code]?.(step) ??
    'The retry was refused. Nothing was started.'
  );
}

/**
 * What became of a change of a story's name that was not answered as saved (STW-111); `now` is the
 * name the story has, as the list reads it since.
 */
export function renameFailureText(error: Error, now: string): string {
  if (isNameConflict(error)) {
    return `The name was changed elsewhere. It is now “${now}”. Save again to replace it.`;
  }
  const code = error instanceof ApiError ? error.code : undefined;
  return code === 'not_found' || code === 'invalid_request'
    ? 'The name was not saved.'
    : 'It is not known whether the name was saved.';
}

/** Whether the name was changed elsewhere since it was read. */
export const isNameConflict = (error: Error | null): boolean =>
  error instanceof ApiError && error.code === 'out_of_date';

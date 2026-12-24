import type { PreAdmissionRefusal } from '@offscreen/story-play/schemas';
import type { StartOutcome } from '../start.types';

const REFUSED = 'This could not be started. Nothing was started.';

const REFUSAL_TEXT: Readonly<Record<PreAdmissionRefusal, string>> = {
  maximum_changed: 'Something changed, so nothing was started. Begin again.',
  allowance_used_up: 'Your sponsored allowance is not enough for this.',
  writing_unavailable: 'Writing is unavailable right now. Try again soon.',
  writing_paused: 'Writing is paused for now.',
  profile_unavailable: 'That Storyteller is unavailable; choose another.',
  invalid_request: 'Your Story Prompt or choices could not be accepted.',
  mode_unavailable: REFUSED,
  // A start is never refused with these.
  not_found: REFUSED,
  inspection_unavailable: REFUSED,
  already_chosen: REFUSED,
  out_of_date: REFUSED,
  not_offered: REFUSED,
  not_retryable: REFUSED,
};

/** What the last start says to the participant; an unknown start is shown apart. */
function problemText(outcome: StartOutcome | null): string | null {
  if (outcome === 'storage_unavailable') {
    return 'This browser cannot keep a record of the start, so nothing was sent. Allow site storage and try again.';
  }
  if (outcome === 'not_found') {
    return 'The server has no record of that start yet. It may still arrive, or it may never have arrived.';
  }
  if (typeof outcome === 'object' && outcome !== null) {
    return REFUSAL_TEXT[outcome.refused];
  }
  return null;
}

/** One alert region whose content changes. */
export function StartProblems({
  outcome,
  unreadable,
}: Readonly<{ outcome: StartOutcome | null; unreadable: boolean }>) {
  const problem = problemText(outcome);
  return (
    <div role="alert">
      {problem ? <p>{problem}</p> : null}
      {unreadable ? (
        <p>
          This tab cannot read its record of an earlier start, so nothing can be
          sent from it. Allow site storage, or close this tab and open the page
          in a new one.
        </p>
      ) : null}
    </div>
  );
}

import type { StartOutcome } from '../start.types';

const REFUSALS = new Map<string, string>([
  ['allowance_used_up', 'Your sponsored allowance is not enough for this.'],
  ['writing_unavailable', 'Writing is unavailable right now. Try again soon.'],
  ['writing_paused', 'Writing is paused for now.'],
  ['profile_unavailable', 'That Storyteller is unavailable; choose another.'],
  ['invalid_request', 'Your Story Prompt or choices could not be accepted.'],
]);

function refusalText(refused: string): string {
  if (refused === 'maximum_changed') {
    return 'Something changed, so nothing was started. Begin again.';
  }
  return (
    REFUSALS.get(refused) ?? 'This could not be started. Nothing was started.'
  );
}

/** What the last start says to the participant; an unknown start is shown apart. */
function problemText(outcome: StartOutcome | null): string | null {
  if (outcome === 'storage_unavailable') {
    return 'This browser cannot keep a record of the start, so nothing was sent. Allow site storage and try again.';
  }
  if (outcome === 'not_found') {
    return 'The server has no record of that start yet. It may still arrive, or it may never have arrived.';
  }
  if (typeof outcome === 'object' && outcome !== null) {
    return refusalText(outcome.refused);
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

import type { StartState } from '@offscreen/story-play/schemas';

const ACTIVITY_LABEL: Record<string, string> = {
  orienting: 'getting oriented',
  researching: 'researching',
  reading: 'reading',
  drafting: 'drafting',
  revising: 'revising',
  submitting: 'finishing',
};

const ANNOUNCEMENT: Record<StartState['state'], string> = {
  not_found: 'This start is not found yet.',
  being_started: 'Your story is being written.',
  failed: 'The opening of your story failed.',
  playable: 'Your story is ready.',
};

/** The Storyteller's activity, only while the server reports the start as being written. */
function toActivitySentence(state: StartState): string {
  return state.state === 'being_started' && state.step?.state === 'writing'
    ? ` The Storyteller is ${ACTIVITY_LABEL[state.step.activity] ?? 'working'}.`
    : '';
}

/** The polite announcement: only what the server reported, or that a read is under way. */
export function toAnnouncement(
  state: StartState | undefined,
  checking: boolean,
): string {
  if (!state) {
    return checking ? 'Checking whether your story started.' : '';
  }
  return `${ANNOUNCEMENT[state.state]}${toActivitySentence(state)}`;
}

/** A check is offered while the read failed or the state can still change by itself. */
export function offersCheck(state: StartState | undefined, failed: boolean) {
  return failed || state?.state === 'not_found';
}

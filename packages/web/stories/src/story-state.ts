import type { StorySummary } from '@offscreen/story-play/schemas';

type State = StorySummary['state'];

/** Whether the Storyteller is writing it now, so that its state changes by itself. */
export const isBeingWritten = (state: State) =>
  state === 'being_set_up' || state === 'being_started';

/** How a story stands, in the words of its page where the page has them (STW-120). */
export const STATE_TEXT: Record<State, string> = {
  being_set_up: 'The setup is being written.',
  setup_failed: 'The setup could not be written.',
  set_up: 'The setup is ready.',
  being_started: 'The first passage is being written.',
  opening_failed: 'The first passage could not be written.',
  playable: 'Ready to play.',
  ended: 'The story has ended.',
};

/** The step Home offers into the only story; only a playable one is continued (STW-86, STW-97, STW-147). */
export const HOME_ACTION: Record<State, string> = {
  being_set_up: 'See how it is going',
  setup_failed: 'See what happened',
  set_up: 'See the setup',
  being_started: 'See how it is going',
  opening_failed: 'See what happened',
  playable: 'Continue',
  ended: 'Read it',
};

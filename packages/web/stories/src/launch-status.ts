import type {
  Activity,
  StartState,
  StepState,
} from '@offscreen/story-play/schemas';

type FailureReason = Extract<StepState, { state: 'failed' }>['reason'];

const ACTIVITY_LABEL: Record<Activity, string> = {
  orienting: 'getting oriented',
  researching: 'researching',
  reading: 'reading',
  drafting: 'drafting',
  revising: 'revising',
  submitting: 'finishing',
};

/** Why the step failed, as the server reports it, and what to do next (STW-85, STW-98). */
const FAILURE: Record<FailureReason, (step: string) => string> = {
  work_limit: (step) =>
    `The Storyteller reached its work limit. Retry the ${step} to go on.`,
  deadline: (step) =>
    `The Storyteller ran out of time. Retry the ${step} to go on.`,
  invalid_proposal: (step) =>
    `The Storyteller proposed something the story cannot use. Retry the ${step}.`,
  model_failure: (step) => `The writing model failed. Retry the ${step}.`,
  cancelled: (step) => `The writing was cancelled. Retry the ${step}.`,
  paused: (step) =>
    `Writing was paused. Retry the ${step} after the pause is lifted.`,
};

/** A failure that the server offers no retry of: a setup written for an earlier prompt. */
const NO_RETRY = 'Open the story to write a new setup.';

const ANNOUNCEMENT: Record<StartState['state'], string> = {
  not_found: 'This start is not found yet.',
  being_started: 'Your story is being written.',
  failed: 'The opening of your story failed.',
  playable: 'Your story is ready.',
  being_set_up: 'Your story is being set up.',
  set_up:
    'Your story is set up. It waits for you to ask for the first passage.',
  setup_failed: 'The setup of your story failed.',
};

/** Whether the setup or the opening of a start is being written. */
export const isBeingWritten = (state: StartState | undefined) =>
  state?.state === 'being_started' || state?.state === 'being_set_up';

/** What the server reports of the step: the activity of a start being written, or why one failed. */
function toStepSentence(state: StartState): string {
  if (state.state === 'not_found' || !state.step) {
    return '';
  }
  const { step } = state;
  if (step.state === 'writing') {
    return isBeingWritten(state)
      ? ` The Storyteller is ${ACTIVITY_LABEL[step.activity]}.`
      : '';
  }
  if (state.state === 'failed') {
    return ` ${FAILURE[step.reason]('opening')}`;
  }
  if (state.state !== 'setup_failed') {
    return '';
  }
  return step.retry ? ` ${FAILURE[step.reason]('setup')}` : ` ${NO_RETRY}`;
}

/** The polite announcement: only what the server reported, or that a read is under way. */
export function toAnnouncement(
  state: StartState | undefined,
  checking: boolean,
): string {
  if (!state) {
    return checking ? 'Checking whether your story started.' : '';
  }
  return `${ANNOUNCEMENT[state.state]}${toStepSentence(state)}`;
}

const TITLES = {
  playable: 'Your story is ready · Storyhand',
  failed: 'The opening of your story failed · Storyhand',
  set_up: 'Your story is set up · Storyhand',
  setup_failed: 'The setup of your story failed · Storyhand',
} as const;

/** The tab's title once a start has ended; a failure read before a failed read is not named (STW-93). */
export function toTitle(
  state: StartState | undefined,
  failed: boolean,
): string | null {
  if (state?.state === 'playable' || state?.state === 'set_up') {
    return TITLES[state.state];
  }
  if (state?.state === 'failed' || state?.state === 'setup_failed') {
    return failed ? null : TITLES[state.state];
  }
  return null;
}

/** A check is offered until an answer settles the start, so it stays while it is pressed (STW-30). */
export function offersCheck(state: StartState | undefined, failed: boolean) {
  return failed || !state || state.state === 'not_found';
}

/** What the reads of a start say of the watching itself (STW-82, STW-92). */
export function toWatching(
  read: {
    data: StartState | undefined;
    isFetching: boolean;
    isError: boolean;
    errorUpdateCount: number;
  },
  /** A read that failed is followed by another. */
  followed: boolean,
) {
  const { data: state } = read;
  // Until a first answer, a read that failed stays said while the next one is under way.
  const unanswered = !state && read.errorUpdateCount > 0;
  const writing =
    state && state.state !== 'not_found' && isBeingWritten(state)
      ? state.storyId
      : undefined;
  return {
    failed: read.isError || unanswered,
    checking: read.isFetching || (unanswered && followed),
    isWriting: writing !== undefined,
    /** The story whose changes are listened to. */
    listenedStoryId: followed ? writing : undefined,
  };
}

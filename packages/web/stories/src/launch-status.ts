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

/** Why the opening failed, as the server reports it, and what to do next (STW-85). */
const FAILURE: Record<FailureReason, string> = {
  work_limit:
    'The Storyteller reached its work limit. Retry the opening to go on.',
  deadline: 'The Storyteller ran out of time. Retry the opening to go on.',
  invalid_proposal:
    'The Storyteller proposed something the story cannot use. Retry the opening.',
  model_failure: 'The writing model failed. Retry the opening.',
  cancelled: 'The writing was cancelled. Retry the opening.',
  paused: 'Writing was paused. Retry the opening after the pause is lifted.',
};

const ANNOUNCEMENT: Record<StartState['state'], string> = {
  not_found: 'This start is not found yet.',
  being_started: 'Your story is being written.',
  failed: 'The opening of your story failed.',
  playable: 'Your story is ready.',
  being_set_up: 'Your story is being set up.',
  set_up: 'Your story is set up.',
  setup_failed: 'The setup of your story failed.',
};

/** What the server reports of the step: the activity of a start being written, or why one failed. */
function toStepSentence(state: StartState): string {
  if (state.state === 'being_started' && state.step?.state === 'writing') {
    return ` The Storyteller is ${ACTIVITY_LABEL[state.step.activity]}.`;
  }
  return state.state === 'failed' && state.step?.state === 'failed'
    ? ` ${FAILURE[state.step.reason]}`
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
  return `${ANNOUNCEMENT[state.state]}${toStepSentence(state)}`;
}

const TITLES = {
  playable: 'Your story is ready · Storyhand',
  failed: 'The opening of your story failed · Storyhand',
} as const;

/** The tab's title once a start has ended; a failure read before a failed read is not named (STW-93). */
export function toTitle(
  state: StartState | undefined,
  failed: boolean,
): string | null {
  if (state?.state === 'playable') {
    return TITLES.playable;
  }
  return state?.state === 'failed' && !failed ? TITLES.failed : null;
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
  const writing = state?.state === 'being_started' ? state.storyId : undefined;
  return {
    failed: read.isError || unanswered,
    checking: read.isFetching || (unanswered && followed),
    isWriting: writing !== undefined,
    /** The story whose changes are listened to. */
    listenedStoryId: followed ? writing : undefined,
  };
}

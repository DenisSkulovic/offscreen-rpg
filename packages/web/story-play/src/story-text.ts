import type { NoticeCode } from './refusals';
import type { Command } from './hooks/use-command';
import type { StepState, StoryView } from '@offscreen/story-play/schemas';

const ACTIVITY_TEXT = {
  orienting: 'The Storyteller is getting oriented.',
  researching: 'The Storyteller is researching.',
  reading: 'The Storyteller is reading.',
  drafting: 'The Storyteller is drafting.',
  revising: 'The Storyteller is revising.',
  submitting: 'The Storyteller is finishing the passage.',
} as const;

const FAILURE_TEXT = {
  work_limit: 'The Storyteller reached its work limit.',
  deadline: 'The Storyteller ran out of time.',
  invalid_proposal: 'The Storyteller proposed something the story cannot use.',
  model_failure: 'The writing model failed.',
  cancelled: 'The writing was cancelled.',
  paused: 'Writing was paused.',
} as const;

/** What the server reports the step is doing; nothing is invented. */
export function stepText(step: StepState): string {
  switch (step.state) {
    case 'writing':
      return ACTIVITY_TEXT[step.activity];
    case 'failed':
      return `Writing did not finish, and the story is unchanged. ${FAILURE_TEXT[step.reason]} Anything it used counts against your allowance.`;
  }
}

const NOTICE_TEXT: Record<NoticeCode, string> = {
  maximumChanged: '',
  allowanceUsedUp:
    'Your sponsored allowance cannot pay for this. Nothing was started.',
  writingPaused: 'Writing is paused for now. Nothing was started.',
  writerUnavailable:
    'The Storyteller cannot write right now. Nothing was started; try again soon.',
  movedOn: 'The story moved on, so nothing was started.',
  refused: 'The request was refused. Nothing was started.',
  storageUnavailable:
    'This browser cannot keep a record of the request, so nothing was sent. Allow site storage and try again.',
  stillUnknown:
    'It is not yet known whether your request was received. Do not repeat it; check again.',
};

/** The notice's wording, never with an amount (SPW-5); `again` names what the participant does next. */
export function noticeText(code: NoticeCode, again = 'Choose again'): string {
  if (code === 'maximumChanged') {
    return `Something changed, so nothing was started. ${again}.`;
  }
  return NOTICE_TEXT[code];
}

/** Received, pending and settled, each in its own words; the text changes only on a transition. */
function politeText(
  view: StoryView,
  command: Command,
  settled: boolean,
): string {
  if (command.sending) {
    return 'Sending your request.';
  }
  if (command.record) {
    return 'Your last request is not confirmed yet.';
  }
  const step = view.continuation;
  if (step?.state === 'writing') {
    return 'Your choice was received. The next passage is being written.';
  }
  return settled ? 'A new passage is ready.' : '';
}

/** What the screen's one live region says: the read's state first, then the story's. */
export function announcement(
  read: { pending: boolean; refused: boolean; view: StoryView | undefined },
  command: Command,
  settled: boolean,
): string {
  if (read.refused) {
    return 'This story is not available.';
  }
  if (read.view) {
    return politeText(read.view, command, settled);
  }
  return read.pending ? 'Loading the story.' : '';
}

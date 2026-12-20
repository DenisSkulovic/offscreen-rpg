import type { Command, CommandNotice, NoticeCode } from './use-command';
import type { StepState, StoryView } from '@offscreen/story-play/schemas';

/** An exact decimal rendering of micro-USD: a maximum is never rounded down. */
export function formatMicrousd(microusd: string): string {
  const digits = microusd.padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `US$${digits.slice(0, -6)}.${fraction}`;
}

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
} as const;

/** What the server reports the step is doing; nothing is invented. */
export function stepText(step: StepState): string {
  switch (step.state) {
    case 'writing':
      return ACTIVITY_TEXT[step.activity];
    case 'failed':
      return `Writing did not finish, and the story is unchanged. ${FAILURE_TEXT[step.reason]}`;
    case 'held':
      return 'It is not yet known whether this step was charged, so the story is waiting.';
  }
}

/** A reason the server reported for why the next step cannot start now. */
export function blockedText(
  blocked: NonNullable<StoryView['next']>['blocked'],
): string {
  if (blocked === 'live_writing_unavailable') {
    return 'Live writing is not available to you now.';
  }
  return blocked === 'writer_busy'
    ? 'Another story is being written. You can continue when it finishes.'
    : '';
}

const NOTICE_TEXT: Record<NoticeCode, string> = {
  maximumChanged: '',
  allowanceUsedUp:
    'Your sponsored allowance cannot pay for this. Nothing was started.',
  liveWritingUnavailable:
    'Live writing is not available to you now. Nothing was started.',
  writerUnavailable:
    'The Storyteller cannot write right now. Nothing was started; try again soon.',
  movedOn: 'The story moved on, so nothing was started.',
  refused: 'The request was refused. Nothing was started.',
  storageUnavailable:
    'This browser cannot keep a record of the request, so nothing was sent. Allow site storage and try again.',
  stillUnknown:
    'It is not yet known whether your request was received. Do not repeat it; check again.',
};

/** The notice's wording, with only the maximum the server sent; `again` names what the participant does to agree. */
export function noticeText(
  { code, maximum }: CommandNotice,
  again = 'Choose again',
): string {
  if (code === 'maximumChanged') {
    const now = maximum ? ` It is now ${formatMicrousd(maximum)}.` : '';
    return `The maximum changed, so nothing was admitted.${now} ${again} to agree to it.`;
  }
  return NOTICE_TEXT[code];
}

/** Received, pending and settled, each in its own words; the text changes only on a transition. */
export function politeText(
  view: StoryView,
  command: Command,
  settled: boolean,
): string {
  if (command.sending) {
    return 'Sending your request.';
  }
  if (command.pointer) {
    return 'Your last request is not confirmed yet.';
  }
  const step = view.continuation;
  if (step?.state === 'writing') {
    return 'Your choice was received. The next passage is being written.';
  }
  if (step?.state === 'held') {
    return stepText(step);
  }
  return settled ? 'A new passage is ready.' : '';
}

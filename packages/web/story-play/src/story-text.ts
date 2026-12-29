import type { StepState, StoryView } from '@offscreen/story-play/schemas';
import type { CommandStatus } from './command-record';
import type { CommandBody, StorySnapshot } from './queries';
import { isDefinitive, type NoticeCode, refusalNotice } from './refusals';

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

const UNFINISHED_TEXT = {
  passage: 'Writing did not finish, and the story is unchanged.',
  setup: 'The setup could not be written.',
} as const;

/** What the server reports the step is doing; nothing is invented. */
export function stepText(
  step: StepState,
  written: keyof typeof UNFINISHED_TEXT = 'passage',
): string {
  switch (step.state) {
    case 'writing':
      return written === 'setup' && step.activity === 'submitting'
        ? 'The Storyteller is finishing the setup.'
        : ACTIVITY_TEXT[step.activity];
    case 'failed':
      return `${UNFINISHED_TEXT[written]} ${FAILURE_TEXT[step.reason]} Anything it used counts against your allowance.`;
  }
}

export const DECISION_TEXT =
  'The Story Prompt has changed since the setup was written.';

const NOTICE_TEXT: Record<NoticeCode, string> = {
  maximumChanged: '',
  allowanceUsedUp: 'Your allowance cannot pay for this. Nothing was started.',
  writingPaused: 'Writing is paused for now. Nothing was started.',
  writerUnavailable:
    'The Storyteller cannot write right now. Nothing was started; try again soon.',
  movedOn: 'The story moved on, so nothing was started.',
  beingWritten: 'A setup is being written, so nothing was started.',
  decisionOpen:
    'The Story Prompt has changed since the setup was written, so nothing was started. Write a new setup first.',
  refused: 'The request was refused. Nothing was started.',
  storageUnavailable:
    'This browser cannot keep a record of the request, so nothing was sent. Allow site storage and try again.',
  stillUnknown: 'It is not yet known whether your request was received.',
};

/** The notice's wording, never with an amount (SPW-14); `again` names what the participant does next. */
export function noticeText(code: NoticeCode, again = 'Choose again'): string {
  if (code === 'maximumChanged') {
    return `Something changed, so nothing was started. ${again}.`;
  }
  return NOTICE_TEXT[code];
}

/** What a notice asks for next after this command; only a choice is chosen again (SPW-61). */
export const againAfter = (command: CommandBody | null) =>
  command && command.kind !== 'choose' ? 'Try again' : undefined;

/** A refusal in the wording of a refused choice; any other answer proves nothing (SPW-75). */
export function illustrationFailureText(error: unknown): string {
  // web-http refuses a malformed request before it sends one.
  if (error instanceof TypeError) {
    return 'The request could not be sent. Nothing was started.';
  }
  if (!isDefinitive(error)) {
    return 'It is not yet known whether your request was received. Asking again cannot illustrate the passage twice.';
  }
  return noticeText(refusalNotice(error), 'Ask again');
}

export const OFFLINE_TEXT =
  'You are offline. Nothing in the story changed because of this; the page updates when you reconnect.';

/** What is announced of the participant's own request while it is not settled. */
const REQUEST_TEXT: Partial<Record<CommandStatus, string>> = {
  sending: 'Sending your request.',
  resending: 'Sending your request.',
  unconfirmed: 'Your last request is not confirmed yet.',
  checking: 'Your last request is not confirmed yet.',
};

/**
 * What is announced of the story and the participant's request: a refused story; received, pending
 * and settled, each in its own words. A failed step is none of them.
 */
export function announcement(
  story: StorySnapshot | undefined,
  {
    status,
    pressed,
    notice,
  }: {
    status: CommandStatus;
    pressed: CommandBody | null;
    notice: NoticeCode | null;
  },
  isSettled: boolean,
): string {
  if (!story) {
    return '';
  }
  if (story.kind === 'refused') {
    return 'This story is not available.';
  }
  const request = REQUEST_TEXT[status];
  if (request) {
    return request;
  }
  if (story.view.setup) {
    return setupText(story.view.setup, story.view.continuation);
  }
  if (story.view.continuation?.state === 'writing') {
    return `${isOwnChoice(story.view, pressed) ? 'Your choice was received. ' : ''}The next passage is being written.`;
  }
  if (story.view.continuation?.state === 'failed') {
    return '';
  }
  return settledText(story.view, { pressed, notice }, isSettled);
}

/** The page shows an open decision to who may play, and to nobody else. */
export const isDecisionShown = ({
  decisionOpen,
  commands,
}: NonNullable<StoryView['setup']>) =>
  decisionOpen && commands.requestSetup !== undefined;

/** What the page says of the setup; why one failed is told by the region of failures. */
function setupText(
  setup: NonNullable<StoryView['setup']>,
  step: StepState | null,
): string {
  if (step?.state === 'writing') {
    return 'The setup is being written.';
  }
  if (isDecisionShown(setup)) {
    return DECISION_TEXT;
  }
  if (!step) {
    return 'The setup is ready.';
  }
  return setup.current === null ? '' : 'The present setup stays.';
}

/** A choice refused on this passage is told by its alert; the passage is old news by then. */
function settledText(
  view: StoryView,
  {
    pressed,
    notice,
  }: { pressed: CommandBody | null; notice: NoticeCode | null },
  isSettled: boolean,
): string {
  const isRefusedHere =
    notice !== null &&
    pressed?.kind === 'choose' &&
    pressed.passage === view.passage?.number;
  return isSettled && !isRefusedHere ? 'A new passage is ready.' : '';
}

/** Whether what is being written follows from the option pressed on this screen (SPW-15). */
const isOwnChoice = ({ passage }: StoryView, pressed: CommandBody | null) =>
  pressed?.kind === 'choose' &&
  pressed.passage === passage?.number &&
  pressed.option === passage.chosen;

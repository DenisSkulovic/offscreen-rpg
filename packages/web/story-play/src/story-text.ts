import type { PlayerPhase, StoryView } from '@offscreen/story-play/schemas';
import type { Command, CommandNotice } from './use-command';

/** What the server reports the story is doing; completed says nothing. */
export function phaseText(phase: PlayerPhase): string {
  switch (phase) {
    case 'preparing':
      return 'Preparing the story.';
    case 'writing':
      return 'Writing.';
    case 'researching':
      return 'Researching.';
    case 'awaiting_publication':
      return 'Finishing the passage.';
    case 'held':
      return 'The story is waiting.';
    case 'failed':
      return 'Writing did not finish.';
    case 'completed':
      return '';
  }
}

export const NOTICES: Record<CommandNotice, string> = {
  capChanged:
    'The maximum went up, so nothing was sent. Review the new amount and click again.',
  storageUnavailable:
    'This browser cannot keep a record of the request, so nothing was sent. Allow site storage and try again.',
  quoteUnavailable: 'The cost could not be confirmed, so nothing was sent.',
  insufficientAllowance:
    'Your sponsored allowance is not enough for this. Nothing was started.',
  movedOn: 'The story moved on, so nothing was started.',
  quoteExpired: 'The quoted maximum expired. Nothing was started.',
  refused: 'The request was refused. Nothing was started.',
  stillUnknown:
    'It is not yet known whether your request was received. Do not repeat it; check again. A request that never arrived can be confirmed once its quote has expired.',
  notAdmitted:
    'Your request was not accepted, so nothing was started. You can choose again.',
  notRecorded:
    'The story no longer allows that request. This is its current state.',
};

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
  const operation = view.activeOperation;
  if (operation && view.phase !== 'failed') {
    const what = operation.acceptedOptionLabel ? 'choice' : 'request';
    return `Your ${what} was received. The next passage is being written.`;
  }
  if (view.phase === 'held') {
    return phaseText('held');
  }
  return settled ? 'A new passage is ready.' : '';
}

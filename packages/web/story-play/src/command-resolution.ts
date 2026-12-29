import type { StoryView } from '@offscreen/story-play/schemas';
import type { CommandRecord } from './command-record';
import type { StorySnapshot } from './queries';

/**
 * Whether the story view shows what the recorded command asked for: a continuation of its passage
 * or a later passage, the failed attempt tried again, a later setup step, a later setup or that
 * the story has begun. A view that shows none of it proves nothing.
 */
function isResolved(view: StoryView, { command }: CommandRecord): boolean {
  switch (command.kind) {
    case 'choose':
      return isChoiceTaken(view, command);
    case 'retry':
      return isTriedAgain(view, command);
    case 'setup':
      return isSetupFollowed(view, command);
    case 'begin':
      return !view.setup || (view.setup.current ?? 0) > command.setup;
  }
}

type Sent<K> = Extract<CommandRecord['command'], { kind: K }>;

const isTriedAgain = ({ continuation }: StoryView, command: Sent<'retry'>) =>
  continuation?.state !== 'failed' ||
  continuation.retry?.attemptId !== command.attemptId;

/** A later setup step, which only a view that offers another setup names, or a story begun. */
function isSetupFollowed({ setup }: StoryView, command: Sent<'setup'>) {
  const latest = setup?.commands.requestSetup?.stepId;
  return !setup || (latest !== undefined && latest !== command.stepId);
}

/** The passage was continued, or the story moved past it. */
function isChoiceTaken(view: StoryView, command: Sent<'choose'>): boolean {
  const { passage } = view;
  if (!passage || passage.number < command.passage) {
    return false;
  }
  return (
    passage.number > command.passage ||
    view.continuation !== null ||
    passage.chosen !== undefined
  );
}

/** The view a page was rendered with may be older than the command, so it proves nothing. */
export const resolvedBy = (
  story: StorySnapshot | undefined,
  record: CommandRecord,
) =>
  story?.kind === 'story' && !story.rendered && isResolved(story.view, record);

/** Where the story stands: what a refusal is about, and stops being about once it changes. */
export function positionOf(story: StorySnapshot | undefined) {
  if (story?.kind !== 'story') {
    return undefined;
  }
  const { passage, continuation, setup } = story.view;
  return JSON.stringify([
    passage?.number,
    continuation?.state,
    setup?.current,
    setup?.decisionOpen,
    setup?.commands.requestSetup?.stepId,
  ]);
}

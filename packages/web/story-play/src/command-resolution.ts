import type { StoryView } from '@offscreen/story-play/schemas';
import type { CommandRecord } from './command-record';
import type { StorySnapshot } from './queries';

/**
 * Whether the story view shows what the recorded command asked for: a continuation of its
 * passage (it was admitted), another choice or a later passage (the story moved on). A view
 * that shows none of it proves nothing.
 */
function isResolved(view: StoryView, record: CommandRecord): boolean {
  const { command } = record;
  if (command.kind === 'choose') {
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
  const { continuation } = view;
  return (
    continuation?.state !== 'failed' ||
    continuation.retry?.attemptId !== command.attemptId
  );
}

/** The view a page was rendered with may be older than the command, so it proves nothing. */
export const resolvedBy = (
  story: StorySnapshot | undefined,
  record: CommandRecord,
) =>
  story?.kind === 'story' && !story.rendered && isResolved(story.view, record);

/** Where the story stands: what a refusal is about, and stops being about once it changes. */
export const positionOf = (story: StorySnapshot | undefined) =>
  story?.kind === 'story'
    ? `${String(story.view.passage?.number)}:${String(story.view.continuation?.state)}`
    : undefined;

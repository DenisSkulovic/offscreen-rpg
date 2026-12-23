import type { StoryView } from '@offscreen/story-play/schemas';
import type { CommandPointer } from './command-record';
import type { StorySnapshot } from './queries';

/**
 * Whether the story view shows what the recorded command asked for: a continuation of its
 * passage (it was admitted), another choice or a later passage (the story moved on). A view
 * that shows none of it proves nothing.
 */
export function isResolved(view: StoryView, pointer: CommandPointer): boolean {
  const { command } = pointer;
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
    continuation.retry.attemptId !== command.attemptId
  );
}

export const resolvedBy = (
  snapshot: StorySnapshot | undefined,
  pointer: CommandPointer,
) => snapshot?.kind === 'story' && isResolved(snapshot.view, pointer);

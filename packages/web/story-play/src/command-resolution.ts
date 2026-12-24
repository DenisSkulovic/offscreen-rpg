import type { StoryView } from '@offscreen/story-play/schemas';
import type { CommandRecord } from './command-record';
import type { StorySnapshot } from './queries';

/**
 * Whether the story view shows what the recorded command asked for: a continuation of its
 * passage (it was admitted), another choice or a later passage (the story moved on). A view
 * that shows none of it proves nothing.
 */
export function isResolved(view: StoryView, record: CommandRecord): boolean {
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
    continuation.retry.attemptId !== command.attemptId
  );
}

export const resolvedBy = (
  snapshot: StorySnapshot | undefined,
  record: CommandRecord,
) => snapshot?.kind === 'story' && isResolved(snapshot.view, record);

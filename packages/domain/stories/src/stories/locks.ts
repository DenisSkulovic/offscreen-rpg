import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { story, storyMember } from '../db/tables.js';

export type LockMode = 'update' | 'share' | 'no key update';

/** Lock rank 1: the story root. Absent when the story does not exist. */
export async function lockStory(tx: Tx, storyId: string, mode: LockMode) {
  const [row] = await tx
    .select({
      id: story.id,
      managedCollectionId: story.managedCollectionId,
      currentConfigurationRevision: story.currentConfigurationRevision,
    })
    .from(story)
    .where(eq(story.id, storyId))
    .for(mode);
  return row;
}

/** Lock rank 2: one member row. Absent when the user is not a member. */
export async function lockMember(
  tx: Tx,
  storyId: string,
  userId: string,
  mode: LockMode,
) {
  const [row] = await tx
    .select({
      id: storyMember.id,
      userId: storyMember.userId,
      canAdmin: storyMember.canAdmin,
      canRead: storyMember.canRead,
      canPlay: storyMember.canPlay,
    })
    .from(storyMember)
    .where(
      and(eq(storyMember.storyId, storyId), eq(storyMember.userId, userId)),
    )
    .for(mode);
  return row;
}

/**
 * The story root `FOR NO KEY UPDATE` for a Story Play root holder (admission,
 * publication). It conflicts with every other root holder, but not with the
 * `FOR KEY SHARE` that foreign-key inserts into rows referencing the story take.
 * Absent when the story does not exist.
 */
export async function lockStoryRoot(tx: Tx, storyId: string) {
  const row = await lockStory(tx, storyId, 'no key update');
  return row
    ? {
        managedCollectionId: row.managedCollectionId,
        currentConfigurationRevision: row.currentConfigurationRevision,
      }
    : undefined;
}

import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story } from '../db/stories.table.js';

export type LockMode = 'update' | 'share' | 'no key update';

/** A story as it begins: its first configuration is revision 1. */
export interface NewStoryRoot {
  readonly id: string;
  readonly title: string;
  readonly managedCollectionId: string;
}

/** The story root rows. */
export class StoryRepository {
  /** Lock rank 1: the story root. Absent when the story does not exist. */
  async lock(tx: Tx, storyId: string, mode: LockMode) {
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

  async readRoot(tx: Tx, storyId: string) {
    const [row] = await tx
      .select({
        revision: story.currentConfigurationRevision,
        libraryId: story.managedCollectionId,
      })
      .from(story)
      .where(eq(story.id, storyId));
    return row;
  }

  async findTitle(tx: Db | Tx, storyId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ title: story.title })
      .from(story)
      .where(eq(story.id, storyId));
    return row?.title;
  }

  async findLibraryId(
    tx: Db | Tx,
    storyId: string,
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ libraryId: story.managedCollectionId })
      .from(story)
      .where(eq(story.id, storyId));
    return row?.libraryId;
  }

  async insert(tx: Tx, root: NewStoryRoot): Promise<void> {
    await tx.insert(story).values({
      id: root.id,
      title: root.title,
      lifecycle: 'active',
      managedCollectionId: root.managedCollectionId,
      currentConfigurationRevision: 1,
    });
  }

  async setConfigurationRevision(
    tx: Tx,
    storyId: string,
    revision: number,
  ): Promise<void> {
    await tx
      .update(story)
      .set({ currentConfigurationRevision: revision })
      .where(eq(story.id, storyId));
  }
}

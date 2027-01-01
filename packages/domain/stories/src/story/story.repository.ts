import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story, storyMember } from '../db/stories.table.js';
import type { Position } from './list-cursor.rules.js';

export type LockMode = 'update' | 'share' | 'no key update';

/** A story as it begins: its first configuration is revision 1. */
export interface NewStoryRoot {
  readonly id: string;
  readonly title: string;
  readonly libraryId: string;
}

/** The story root rows, a new story's owner row and a member's list of stories. */
export class StoryRepository {
  /** Lock rank 1: the story root. Absent when the story does not exist. */
  async lock(tx: Tx, storyId: string, mode: LockMode) {
    const [row] = await tx
      .select({
        id: story.id,
        title: story.title,
        libraryId: story.managedCollectionId,
        currentConfigurationRevision: story.currentConfigurationRevision,
        erasedAt: story.erasedAt,
      })
      .from(story)
      .where(eq(story.id, storyId))
      .for(mode);
    return row;
  }

  /** One story's own row, unlocked. Absent when the story does not exist. */
  async find(tx: Db | Tx, storyId: string) {
    const [row] = await tx
      .select({
        title: story.title,
        libraryId: story.managedCollectionId,
        currentConfigurationRevision: story.currentConfigurationRevision,
        erasedAt: story.erasedAt,
      })
      .from(story)
      .where(eq(story.id, storyId));
    return row;
  }

  /** A new root and its creator's member row, with all three capabilities. */
  async insert(tx: Tx, root: NewStoryRoot, ownerUserId: string): Promise<void> {
    await tx.insert(story).values({
      id: root.id,
      title: root.title,
      lifecycle: 'active',
      managedCollectionId: root.libraryId,
      currentConfigurationRevision: 1,
    });
    await tx.insert(storyMember).values({
      id: randomUUID(),
      storyId: root.id,
      userId: ownerUserId,
      canAdmin: true,
      canRead: true,
      canPlay: true,
    });
  }

  /** The stories a member may read, newest membership first. */
  async listReadable(
    db: Db | Tx,
    userId: string,
    after: Position | undefined,
    take: number,
  ) {
    return await db
      .select({
        storyId: storyMember.storyId,
        title: story.title,
        canAdmin: storyMember.canAdmin,
        canRead: storyMember.canRead,
        canPlay: storyMember.canPlay,
        createdAt: storyMember.createdAt,
      })
      .from(storyMember)
      .innerJoin(story, eq(story.id, storyMember.storyId))
      .where(
        and(
          eq(storyMember.userId, userId),
          eq(storyMember.canRead, true),
          after === undefined
            ? undefined
            : sql`(${storyMember.createdAt}, ${storyMember.storyId}) < (${after.createdAt}::timestamptz, ${after.storyId}::uuid)`,
        ),
      )
      .orderBy(desc(storyMember.createdAt), desc(storyMember.storyId))
      .limit(take);
  }

  async setTitle(tx: Tx, storyId: string, title: string): Promise<void> {
    await tx.update(story).set({ title }).where(eq(story.id, storyId));
  }

  async setCurrentRevision(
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

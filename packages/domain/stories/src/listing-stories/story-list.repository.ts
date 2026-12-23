import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story, storyMember } from '../db/stories.table.js';
import type { Position } from './list-cursor.rules.js';

/** The stories a member may read, newest membership first. */
export class StoryListRepository {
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
}

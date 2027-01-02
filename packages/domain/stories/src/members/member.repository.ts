import { and, count, eq, isNull, ne } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { story, storyMember } from '../db/stories.table.js';
import type { LockMode } from '../story/story.repository.js';

export interface Capabilities {
  readonly canAdmin: boolean;
  readonly canRead: boolean;
  readonly canPlay: boolean;
}

/** The story member rows. */
export class MemberRepository {
  /** Lock rank 2: one member row. Absent when the user is not a member. */
  async lock(tx: Tx, storyId: string, userId: string, mode: LockMode) {
    const [row] = await tx
      .select({
        id: storyMember.id,
        userId: storyMember.userId,
        canAdmin: storyMember.canAdmin,
        canRead: storyMember.canRead,
        canPlay: storyMember.canPlay,
      })
      .from(storyMember)
      .where(this.matchMember(storyId, userId))
      .for(mode);
    return row;
  }

  /** One member row without a lock. */
  async find(tx: Db | Tx, storyId: string, userId: string) {
    const [row] = await tx
      .select({
        id: storyMember.id,
        canAdmin: storyMember.canAdmin,
        canRead: storyMember.canRead,
        canPlay: storyMember.canPlay,
      })
      .from(storyMember)
      .where(this.matchMember(storyId, userId));
    return row;
  }

  async findId(
    tx: Tx,
    storyId: string,
    userId: string,
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ id: storyMember.id })
      .from(storyMember)
      .where(this.matchMember(storyId, userId));
    return row?.id;
  }

  async countAdmins(tx: Tx, storyId: string): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(storyMember)
      .where(
        and(eq(storyMember.storyId, storyId), eq(storyMember.canAdmin, true)),
      );
    return row?.n ?? 0;
  }

  async countOthers(tx: Tx, storyId: string, userId: string): Promise<number> {
    const [row] = await tx
      .select({ n: count() })
      .from(storyMember)
      .where(
        and(eq(storyMember.storyId, storyId), ne(storyMember.userId, userId)),
      );
    return row?.n ?? 0;
  }

  /** The stories a user is a member of, the erased ones left out, in the order of the list's index. */
  async listStoryIds(
    db: Db | Tx,
    userId: string,
    take: number,
  ): Promise<string[]> {
    const rows = await db
      .select({ storyId: storyMember.storyId })
      .from(storyMember)
      .innerJoin(story, eq(story.id, storyMember.storyId))
      .where(and(eq(storyMember.userId, userId), isNull(story.erasedAt)))
      .orderBy(storyMember.canRead, storyMember.createdAt, storyMember.storyId)
      .limit(take);
    return rows.map(({ storyId }) => storyId);
  }

  async delete(tx: Tx, memberId: string): Promise<void> {
    await tx.delete(storyMember).where(eq(storyMember.id, memberId));
  }

  async updateCapabilities(
    tx: Tx,
    memberId: string,
    { canAdmin, canRead, canPlay }: Capabilities,
  ): Promise<void> {
    await tx
      .update(storyMember)
      .set({ canAdmin, canRead, canPlay })
      .where(eq(storyMember.id, memberId));
  }

  private matchMember(storyId: string, userId: string) {
    return and(
      eq(storyMember.storyId, storyId),
      eq(storyMember.userId, userId),
    );
  }
}

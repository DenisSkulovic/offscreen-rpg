import { randomUUID } from 'node:crypto';
import { and, count, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyMember } from '../db/stories.table.js';
import type { LockMode } from '../story/story.repository.js';

export interface Capabilities {
  readonly canAdmin: boolean;
  readonly canRead: boolean;
  readonly canPlay: boolean;
}

const memberOf = (storyId: string, userId: string) =>
  and(eq(storyMember.storyId, storyId), eq(storyMember.userId, userId));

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
      .where(memberOf(storyId, userId))
      .for(mode);
    return row;
  }

  /** One member row without a lock. */
  async find(tx: Tx, storyId: string, userId: string) {
    const [row] = await tx
      .select({
        id: storyMember.id,
        canAdmin: storyMember.canAdmin,
        canRead: storyMember.canRead,
        canPlay: storyMember.canPlay,
      })
      .from(storyMember)
      .where(memberOf(storyId, userId));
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
      .where(memberOf(storyId, userId));
    return row?.id;
  }

  /** The creator's row, with all three capabilities. */
  async insertOwner(tx: Tx, storyId: string, userId: string): Promise<void> {
    await tx.insert(storyMember).values({
      id: randomUUID(),
      storyId,
      userId,
      canAdmin: true,
      canRead: true,
      canPlay: true,
    });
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
}

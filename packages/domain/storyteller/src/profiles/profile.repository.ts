import { and, eq, ne } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  storytellerProfile,
  storytellerProfileMember,
  type MemberRole,
} from '../db/tables/index.js';
import type { ProfileRoot } from './profile.types.js';

/** Profile roots and their memberships. */
export class ProfileRepository {
  /**
   * Lock the stable profile root. `update` serializes every mutation of the
   * profile (revisions, members, archive); `share` is for readers that must not
   * race a mutation (new selection, clone source).
   */
  async lock(
    tx: Tx,
    profileId: string,
    mode: 'update' | 'share',
  ): Promise<ProfileRoot | undefined> {
    const [root] = await tx
      .select()
      .from(storytellerProfile)
      .where(eq(storytellerProfile.id, profileId))
      .for(mode);
    return root;
  }

  async findRole(
    ex: Executor,
    profileId: string,
    userId: string,
  ): Promise<MemberRole | null> {
    const [row] = await ex
      .select({ role: storytellerProfileMember.role })
      .from(storytellerProfileMember)
      .where(
        and(
          eq(storytellerProfileMember.profileId, profileId),
          eq(storytellerProfileMember.userId, userId),
        ),
      );
    return row?.role ?? null;
  }

  /** Whether an owner other than `userId` exists; callers hold the root lock. */
  async hasOtherOwner(
    tx: Tx,
    profileId: string,
    userId: string,
  ): Promise<boolean> {
    const rows = await tx
      .select({ userId: storytellerProfileMember.userId })
      .from(storytellerProfileMember)
      .where(
        and(
          eq(storytellerProfileMember.profileId, profileId),
          eq(storytellerProfileMember.role, 'OWNER'),
          ne(storytellerProfileMember.userId, userId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** False when a root with this id already exists. */
  async insertCustomRoot(tx: Tx, profileId: string): Promise<boolean> {
    const inserted = await tx
      .insert(storytellerProfile)
      .values({ id: profileId, kind: 'custom' })
      .onConflictDoNothing()
      .returning({ id: storytellerProfile.id });
    return inserted.length > 0;
  }

  /** Does nothing when the id or the built-in key already has a root. */
  async insertBuiltinRoot(
    tx: Tx,
    profileId: string,
    key: string,
  ): Promise<void> {
    await tx
      .insert(storytellerProfile)
      .values({ id: profileId, kind: 'builtin', builtinKey: key })
      .onConflictDoNothing();
  }

  async insertOwner(tx: Tx, profileId: string, userId: string): Promise<void> {
    await tx
      .insert(storytellerProfileMember)
      .values({ profileId, userId, role: 'OWNER' });
  }

  async saveMember(
    tx: Tx,
    member: { profileId: string; userId: string; role: MemberRole },
  ): Promise<void> {
    await tx
      .insert(storytellerProfileMember)
      .values(member)
      .onConflictDoUpdate({
        target: [
          storytellerProfileMember.profileId,
          storytellerProfileMember.userId,
        ],
        set: { role: member.role },
      });
  }

  async deleteMember(tx: Tx, profileId: string, userId: string): Promise<void> {
    await tx
      .delete(storytellerProfileMember)
      .where(
        and(
          eq(storytellerProfileMember.profileId, profileId),
          eq(storytellerProfileMember.userId, userId),
        ),
      );
  }

  async setArchived(
    tx: Tx,
    profileId: string,
    isArchived: boolean,
  ): Promise<void> {
    await tx
      .update(storytellerProfile)
      .set({ isArchived })
      .where(eq(storytellerProfile.id, profileId));
  }

  /** Never changes a custom root. */
  async setBuiltinArchived(
    tx: Tx,
    profileId: string,
    isArchived: boolean,
  ): Promise<void> {
    await tx
      .update(storytellerProfile)
      .set({ isArchived })
      .where(
        and(
          eq(storytellerProfile.id, profileId),
          eq(storytellerProfile.kind, 'builtin'),
        ),
      );
  }

  async setPublic(tx: Tx, profileId: string, isPublic: boolean): Promise<void> {
    await tx
      .update(storytellerProfile)
      .set({ isPublic })
      .where(eq(storytellerProfile.id, profileId));
  }
}

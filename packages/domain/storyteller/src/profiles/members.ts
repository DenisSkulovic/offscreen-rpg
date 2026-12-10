import type { Db, Tx } from '@offscreen/db';
import { and, eq, ne } from 'drizzle-orm';
import {
  storytellerProfileMember,
  type MemberRole,
} from '../db/tables/index.js';
import { canManage } from './sharing.js';
import { mutateExisting, parseScope } from './mutation.js';
import { roleOf } from '../db/queries.js';
import type { MutationResult } from './results.js';
import { requestDigest } from './schemas.js';

export interface SetProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
  role: MemberRole;
}

/** Owner-only. Several equal owners; the last owner cannot be demoted. */
export async function setProfileMember(
  db: Db,
  input: SetProfileMemberInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('set-member', {
    profileId: base.profileId,
    targetUserId: input.targetUserId,
    role: input.role,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'set-member', digest, allow: canManage },
    async (tx) => {
      const current = await roleOf(tx, base.profileId, input.targetUserId);
      if (
        current === 'OWNER' &&
        input.role !== 'OWNER' &&
        !(await hasOtherOwner(tx, base.profileId, input.targetUserId))
      ) {
        return { status: 'last-owner' };
      }
      await tx
        .insert(storytellerProfileMember)
        .values({
          profileId: base.profileId,
          userId: input.targetUserId,
          role: input.role,
        })
        .onConflictDoUpdate({
          target: [
            storytellerProfileMember.profileId,
            storytellerProfileMember.userId,
          ],
          set: { role: input.role },
        });
      return { status: 'ok', revisionId: null };
    },
  );
}

export interface RemoveProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
}

/** Owner-only. Removal deletes the current membership; the last owner stays. */
export async function removeProfileMember(
  db: Db,
  input: RemoveProfileMemberInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('remove-member', {
    profileId: base.profileId,
    targetUserId: input.targetUserId,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'remove-member', digest, allow: canManage },
    async (tx) => {
      const current = await roleOf(tx, base.profileId, input.targetUserId);
      if (
        current === 'OWNER' &&
        !(await hasOtherOwner(tx, base.profileId, input.targetUserId))
      ) {
        return { status: 'last-owner' };
      }
      await tx
        .delete(storytellerProfileMember)
        .where(
          and(
            eq(storytellerProfileMember.profileId, base.profileId),
            eq(storytellerProfileMember.userId, input.targetUserId),
          ),
        );
      return { status: 'ok', revisionId: null };
    },
  );
}

/** Whether an owner other than `targetUserId` exists; callers hold the root lock. */
async function hasOtherOwner(
  tx: Tx,
  profileId: string,
  targetUserId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ userId: storytellerProfileMember.userId })
    .from(storytellerProfileMember)
    .where(
      and(
        eq(storytellerProfileMember.profileId, profileId),
        eq(storytellerProfileMember.role, 'OWNER'),
        ne(storytellerProfileMember.userId, targetUserId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

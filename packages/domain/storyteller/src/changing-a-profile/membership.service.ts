import type { Tx } from '@offscreen/db';
import type { MemberRole } from '../db/tables/index.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import { mutationScopeSchema } from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { MutationResult } from '../profiles/profile.types.js';
import { canManage } from '../profiles/sharing.rules.js';
import { dropsOwner } from './mutation.rules.js';
import type { ProfileMutationService } from './profile-mutation.service.js';

interface RemoveProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
}

type SetProfileMemberInput = RemoveProfileMemberInput & { role: MemberRole };

/** Owner-only membership changes. Several equal owners; the last one stays. */
export class MembershipService {
  constructor(
    private readonly mutations: ProfileMutationService,
    private readonly profiles: Pick<
      ProfileRepository,
      'findRole' | 'hasOtherOwner' | 'saveMember' | 'deleteMember'
    >,
  ) {}

  async setMember(input: SetProfileMemberInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('set-member', {
      profileId: base.profileId,
      targetUserId: input.targetUserId,
      role: input.role,
    });
    return this.mutations.mutate(
      { ...input, ...base, action: 'set-member', digest, allow: canManage },
      async (tx) => {
        const target = { ...base, userId: input.targetUserId };
        if (await this.isLastOwner(tx, target, input.role)) {
          return { status: 'last-owner' };
        }
        await this.profiles.saveMember(tx, {
          profileId: base.profileId,
          userId: input.targetUserId,
          role: input.role,
        });
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /** Removal deletes the current membership. */
  async removeMember(input: RemoveProfileMemberInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('remove-member', {
      profileId: base.profileId,
      targetUserId: input.targetUserId,
    });
    return this.mutations.mutate(
      { ...input, ...base, action: 'remove-member', digest, allow: canManage },
      async (tx) => {
        const target = { ...base, userId: input.targetUserId };
        if (await this.isLastOwner(tx, target, null)) {
          return { status: 'last-owner' };
        }
        await this.profiles.deleteMember(
          tx,
          base.profileId,
          input.targetUserId,
        );
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /** Callers hold the root lock. */
  private async isLastOwner(
    tx: Tx,
    target: { profileId: string; userId: string },
    next: MemberRole | null,
  ): Promise<boolean> {
    const current = await this.profiles.findRole(
      tx,
      target.profileId,
      target.userId,
    );
    return (
      dropsOwner(current, next) &&
      !(await this.profiles.hasOtherOwner(tx, target.profileId, target.userId))
    );
  }
}

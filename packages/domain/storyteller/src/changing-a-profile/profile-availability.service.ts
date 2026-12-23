import { requestDigest } from '../profiles/profile-identity.rules.js';
import {
  mutationScopeSchema,
  visibilityChangeSchema,
} from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { MutationResult } from '../profiles/profile.types.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { canChangeVisibility, canManage } from '../profiles/sharing.rules.js';
import { decideExpectedHead } from './mutation.rules.js';
import type { ProfileMutationService } from './profile-mutation.service.js';

interface SetProfileArchivedInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  isArchived: boolean;
}

type SetProfileVisibilityInput = {
  actorId: string;
  profileId: string;
  requestKey: string;
} & ({ isPublic: true; expectedRevisionId: string } | { isPublic: false });

/** Who may see a profile now: archive and public visibility, neither a revision. */
export class ProfileAvailabilityService {
  constructor(
    private readonly mutations: ProfileMutationService,
    private readonly profiles: Pick<
      ProfileRepository,
      'setArchived' | 'setPublic'
    >,
    private readonly revisions: Pick<RevisionRepository, 'findHead'>,
  ) {}

  /** Reversible owner action; revisions, members and pins are retained. */
  async setArchived(input: SetProfileArchivedInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('availability', {
      profileId: base.profileId,
      isArchived: input.isArchived,
    });
    return this.mutations.mutate(
      { ...input, ...base, action: 'availability', digest, allow: canManage },
      async (tx) => {
        await this.profiles.setArchived(tx, base.profileId, input.isArchived);
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /**
   * Live public read of an active custom profile, set by an owner. Enabling
   * compares the expected revision with the head under the root lock, so an
   * unseen concurrent save is never exposed.
   */
  async setVisibility(
    input: SetProfileVisibilityInput,
  ): Promise<MutationResult> {
    const { actorId, profileId, requestKey, ...rest } = input;
    const base = mutationScopeSchema.parse({ profileId, requestKey });
    const change = visibilityChangeSchema.parse(rest);
    const digest = requestDigest('visibility', {
      profileId: base.profileId,
      ...change,
    });
    return this.mutations.mutate(
      {
        actorId,
        ...base,
        action: 'visibility',
        digest,
        allow: canChangeVisibility,
      },
      async (tx) => {
        let revisionId: string | null = null;
        if (change.isPublic) {
          const found = decideExpectedHead(
            await this.revisions.findHead(tx, base.profileId),
            change.expectedRevisionId,
          );
          if (found.status !== 'current') {
            return found;
          }
          revisionId = found.head.id;
        }
        await this.profiles.setPublic(tx, base.profileId, change.isPublic);
        return { status: 'ok', revisionId };
      },
    );
  }
}

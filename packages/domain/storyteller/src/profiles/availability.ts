import type { Db } from '@offscreen/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { storytellerProfile } from '../db/tables/index.js';
import { canChangeVisibility, canManage } from './sharing.js';
import { mutateExisting, parseScope } from './mutation.js';
import { headRevision } from '../db/queries.js';
import type { MutationResult } from './results.js';
import { requestDigest, uuidSchema } from './schemas.js';

export interface SetProfileAvailabilityInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  isArchived: boolean;
}

/** Reversible owner action; revisions, members and pins are retained. */
export async function setProfileAvailability(
  db: Db,
  input: SetProfileAvailabilityInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('availability', {
    profileId: base.profileId,
    isArchived: input.isArchived,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'availability', digest, allow: canManage },
    async (tx) => {
      await tx
        .update(storytellerProfile)
        .set({ isArchived: input.isArchived })
        .where(eq(storytellerProfile.id, base.profileId));
      return { status: 'ok', revisionId: null };
    },
  );
}

export type SetProfileVisibilityInput = {
  actorId: string;
  profileId: string;
  requestKey: string;
} & ({ isPublic: true; expectedRevisionId: string } | { isPublic: false });

/** Enabling names the exact head the owner saw; disabling needs nothing. */
const visibilityChangeSchema = z.discriminatedUnion('isPublic', [
  z.strictObject({ isPublic: z.literal(true), expectedRevisionId: uuidSchema }),
  z.strictObject({ isPublic: z.literal(false) }),
]);

/**
 * Live public read of an active custom profile, set by an owner. Visibility is
 * current state, not a revision. Enabling compares the expected revision with
 * the head under the root lock, so an unseen concurrent save is never exposed.
 */
export async function setProfileVisibility(
  db: Db,
  input: SetProfileVisibilityInput,
): Promise<MutationResult> {
  const { actorId, profileId, requestKey, ...rest } = input;
  const base = parseScope({ profileId, requestKey });
  const change = visibilityChangeSchema.parse(rest);
  const digest = requestDigest('visibility', {
    profileId: base.profileId,
    ...change,
  });
  return mutateExisting(
    db,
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
        const head = await headRevision(tx, base.profileId);
        if (head?.id !== change.expectedRevisionId) {
          return head
            ? { status: 'stale-revision', headRevisionId: head.id }
            : { status: 'not-available' };
        }
        revisionId = head.id;
      }
      await tx
        .update(storytellerProfile)
        .set({ isPublic: change.isPublic })
        .where(eq(storytellerProfile.id, base.profileId));
      return { status: 'ok', revisionId };
    },
  );
}

import type { Db } from '@offscreen/db';
import { eq } from 'drizzle-orm';
import { storytellerProfile } from '../db/tables.js';
import { canManage } from '../sharing.js';
import { mutateExisting, parseScope } from './mutation.js';
import type { MutationResult } from './results.js';
import { requestDigest } from './schemas.js';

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

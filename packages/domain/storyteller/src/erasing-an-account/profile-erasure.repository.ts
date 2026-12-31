import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
} from '../db/tables/index.js';
import type { ProfileRoot } from '../profiles/profile.types.js';

/** What an erasure reads and deletes. */
export class ProfileErasureRepository {
  /**
   * The custom profiles the account is a member of. Their roots stay locked, in id order, so that
   * no change and no new choice of one runs beside its erasure.
   */
  async lockProfiles(tx: Tx, userId: string): Promise<ProfileRoot[]> {
    return await tx
      .select()
      .from(storytellerProfile)
      .where(
        and(
          eq(storytellerProfile.kind, 'custom'),
          inArray(
            storytellerProfile.id,
            tx
              .select({ id: storytellerProfileMember.profileId })
              .from(storytellerProfileMember)
              .where(eq(storytellerProfileMember.userId, userId)),
          ),
        ),
      )
      .orderBy(asc(storytellerProfile.id))
      .for('update');
  }

  async hasMember(tx: Tx, profileId: string): Promise<boolean> {
    const rows = await tx
      .select({ userId: storytellerProfileMember.userId })
      .from(storytellerProfileMember)
      .where(eq(storytellerProfileMember.profileId, profileId))
      .limit(1);
    return rows.length > 0;
  }

  /** Newest first. */
  async listRevisionIds(tx: Tx, profileId: string): Promise<string[]> {
    const rows = await tx
      .select({ id: storytellerProfileRevision.id })
      .from(storytellerProfileRevision)
      .where(eq(storytellerProfileRevision.profileId, profileId))
      .orderBy(desc(storytellerProfileRevision.revision));
    return rows.map(({ id }) => id);
  }

  /** The revision with its skills and the records of the requests that made or named it. */
  async deleteRevision(tx: Tx, revisionId: string): Promise<void> {
    await tx
      .delete(storytellerProfileReceipt)
      .where(eq(storytellerProfileReceipt.resultRevisionId, revisionId));
    await tx
      .delete(storytellerProfileRevisionSkill)
      .where(eq(storytellerProfileRevisionSkill.profileRevisionId, revisionId));
    await tx
      .delete(storytellerProfileRevision)
      .where(eq(storytellerProfileRevision.id, revisionId));
  }

  /** The root of a profile without a revision, with the records of the requests that name it. */
  async deleteProfile(tx: Tx, profileId: string): Promise<void> {
    await tx
      .delete(storytellerProfileReceipt)
      .where(
        or(
          eq(storytellerProfileReceipt.profileId, profileId),
          eq(storytellerProfileReceipt.resultProfileId, profileId),
        ),
      );
    await tx
      .delete(storytellerProfile)
      .where(eq(storytellerProfile.id, profileId));
  }
}

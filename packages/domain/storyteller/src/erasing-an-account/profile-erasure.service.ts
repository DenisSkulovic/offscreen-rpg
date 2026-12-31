import type { Db, Tx } from '@offscreen/db';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { ProfileRoot } from '../profiles/profile.types.js';
import { chooseErased, isStillUsed } from './erasure.rules.js';
import type { ProfileErasureRepository } from './profile-erasure.repository.js';

/**
 * Erases what a deleted account leaves of its profiles. For a trusted consumer, which decides
 * which account goes and when (STL-107): it asks no role and cannot be undone.
 */
export class ProfileErasureService {
  constructor(
    private readonly profiles: Pick<ProfileRepository, 'deleteMember'>,
    private readonly erasures: ProfileErasureRepository,
  ) {}

  /** An account that is a member of nothing has nothing left, so a repeat succeeds. */
  async eraseAccount(
    db: Db,
    { userId }: { readonly userId: string },
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const roots = await this.erasures.lockProfiles(tx, userId);
      for (const root of roots) {
        await this.leaveProfile(tx, root, userId);
      }
    });
  }

  private async leaveProfile(
    tx: Tx,
    root: ProfileRoot,
    userId: string,
  ): Promise<void> {
    // Before any delete: the database lets one go only in a profile without a member (STL-106).
    await this.profiles.deleteMember(tx, root.id, userId);
    if (await this.erasures.hasMember(tx, root.id)) {
      return;
    }
    const revisionIds = await this.erasures.listRevisionIds(tx, root.id);
    const erased = chooseErased(root, revisionIds);
    let kept = revisionIds.length - erased.length;
    // One at a time: only the database knows which of them a story uses.
    for (const revisionId of erased) {
      if (!(await this.deleteUnused(tx, revisionId))) {
        kept += 1;
      }
    }
    if (kept === 0) {
      await this.erasures.deleteProfile(tx, root.id);
    }
  }

  /** False when a story uses the revision: it stays, with all that goes with it. */
  private async deleteUnused(tx: Tx, revisionId: string): Promise<boolean> {
    try {
      // A savepoint, because a refused statement would otherwise end the whole transaction.
      await tx.transaction((savepoint) =>
        this.erasures.deleteRevision(savepoint, revisionId),
      );
      return true;
    } catch (error) {
      if (isStillUsed(error)) {
        return false;
      }
      throw error;
    }
  }
}

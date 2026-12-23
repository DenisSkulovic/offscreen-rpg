import type { Tx } from '@offscreen/db';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { accessOf, decideSelection } from '../profiles/sharing.rules.js';
import {
  profilePinSchema,
  type ProfilePin,
} from '../schemas/storyteller.schema.js';

export type SelectionResult =
  | { status: 'selectable'; pin: ProfilePin }
  | { status: 'copy-first' }
  | { status: 'not-available' };

/** New selection of a profile into a Story; Stories owns the configuration write. */
export class ProfileSelectionService {
  constructor(
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly revisions: Pick<RevisionRepository, 'findExact'>,
  ) {}

  /**
   * Inside the caller's transaction, root `FOR SHARE`, so archive or a role
   * change cannot interleave: the profile must be a built-in or one the selector
   * OWNS, not archived, and the pin must name one of its revisions. An editor,
   * reader or public reader gets `copy-first`; a profile the selector cannot
   * read at all is `not-available`, the same shape as a missing one. Existing
   * selections are never rechecked here.
   */
  async requireSelectable(
    tx: Tx,
    selectorId: string,
    pin: ProfilePin,
  ): Promise<SelectionResult> {
    const { profileId, revisionId } = profilePinSchema.parse(pin);
    const root = await this.profiles.lock(tx, profileId, 'share');
    if (!root) {
      return { status: 'not-available' };
    }
    const role = await this.profiles.findRole(tx, profileId, selectorId);
    const decision = decideSelection(accessOf(root, role));
    if (decision !== 'selectable') {
      return { status: decision };
    }
    if (!(await this.revisions.findExact(tx, profileId, revisionId))) {
      return { status: 'not-available' };
    }
    return { status: 'selectable', pin: { profileId, revisionId } };
  }
}

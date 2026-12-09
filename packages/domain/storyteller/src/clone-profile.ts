import type { Db } from '@offscreen/db';
import { createRoot } from './profiles/create-profile.js';
import {
  contentOf,
  exactRevision,
  headRevision,
  lockRoot,
  roleOf,
  accessOf,
  skillIdsOf,
} from './profiles/queries.js';
import type { MutationResult } from './profiles/results.js';
import {
  requestDigest,
  requestKeySchema,
  uuidSchema,
} from './profiles/schemas.js';
import { canCopy } from './sharing.js';

export interface CloneProfileInput {
  actorId: string;
  requestKey: string;
  /** The exact revision the caller saw. */
  sourceProfileId: string;
  sourceRevisionId: string;
}

/**
 * Copy-first: one independent private profile (new root, first OWNER, revision 1)
 * from an exact authorized revision. The digest binds the source pin, not the
 * source bytes. A committed receipt is checked before the source is read, so a
 * completed copy still replays after the source is unshared or archived (E1 §5);
 * the replay is returned only while the caller still holds the copy. A new copy
 * locks the source root and requires current read/copy authority. A public-only
 * caller can copy the current head only, otherwise `stale-revision`. No source
 * link, grant or synchronization is stored.
 */
export async function cloneProfile(
  db: Db,
  input: CloneProfileInput,
): Promise<MutationResult> {
  const sourceProfileId = uuidSchema.parse(input.sourceProfileId);
  const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
  requestKeySchema.parse(input.requestKey);
  const digest = requestDigest('clone', { sourceProfileId, sourceRevisionId });
  return createRoot(db, {
    actorId: input.actorId,
    action: 'clone',
    requestKey: input.requestKey,
    digest,
    beforeInsert: async (tx) => {
      const source = await lockRoot(tx, sourceProfileId, 'share');
      if (!source) {
        return { status: 'not-available' };
      }
      const role = await roleOf(tx, sourceProfileId, input.actorId);
      const access = accessOf(source, role);
      if (!canCopy(access)) {
        return { status: 'not-available' };
      }
      const revision = await exactRevision(
        tx,
        sourceProfileId,
        sourceRevisionId,
      );
      if (!revision) {
        return { status: 'not-available' };
      }
      if (role === null) {
        const head = await headRevision(tx, sourceProfileId);
        if (!head || head.id !== revision.id) {
          return {
            status: 'stale-revision',
            headRevisionId: head?.id ?? revision.id,
          };
        }
      }
      return {
        status: 'ok',
        content: contentOf(revision, await skillIdsOf(tx, revision.id)),
      };
    },
  });
}

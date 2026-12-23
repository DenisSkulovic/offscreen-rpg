import type { Tx } from '@offscreen/db';
import { toProfileContent } from '../profiles/content.mapper.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import { requestKeySchema, uuidSchema } from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { MutationResult } from '../profiles/profile.types.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { accessOf, canCopy } from '../profiles/sharing.rules.js';
import type { ProfileCreationService } from './profile-creation.service.js';

export interface CloneProfileInput {
  actorId: string;
  requestKey: string;
  /** The exact revision the caller saw. */
  sourceProfileId: string;
  sourceRevisionId: string;
}

/**
 * Copy-first: one independent private profile from an exact authorized revision.
 * The digest binds the source pin, not the source bytes. A committed receipt is
 * checked before the source is read, so a completed copy still replays after the
 * source is unshared or archived (E1 §5). No source link or grant is stored.
 */
export class ProfileCopyService {
  constructor(
    private readonly creation: ProfileCreationService,
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly revisions: Pick<
      RevisionRepository,
      'findExact' | 'findHead' | 'listSkillIds'
    >,
  ) {}

  async clone(input: CloneProfileInput): Promise<MutationResult> {
    const sourceProfileId = uuidSchema.parse(input.sourceProfileId);
    const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
    requestKeySchema.parse(input.requestKey);
    const source = { sourceProfileId, sourceRevisionId };
    return this.creation.createRoot({
      actorId: input.actorId,
      action: 'clone',
      requestKey: input.requestKey,
      digest: requestDigest('clone', source),
      prepare: (tx) => this.readSource(tx, input.actorId, source),
    });
  }

  /**
   * A new copy locks the source root and needs current read and copy authority.
   * A public-only caller can copy the current head only.
   */
  private async readSource(
    tx: Tx,
    actorId: string,
    source: { sourceProfileId: string; sourceRevisionId: string },
  ) {
    const { sourceProfileId, sourceRevisionId } = source;
    const root = await this.profiles.lock(tx, sourceProfileId, 'share');
    if (!root) {
      return { status: 'not-available' as const };
    }
    const role = await this.profiles.findRole(tx, sourceProfileId, actorId);
    if (!canCopy(accessOf(root, role))) {
      return { status: 'not-available' as const };
    }
    const revision = await this.revisions.findExact(
      tx,
      sourceProfileId,
      sourceRevisionId,
    );
    if (!revision) {
      return { status: 'not-available' as const };
    }
    if (role === null) {
      const head = await this.revisions.findHead(tx, sourceProfileId);
      if (head?.id !== revision.id) {
        return {
          status: 'stale-revision' as const,
          headRevisionId: head?.id ?? revision.id,
        };
      }
    }
    const skillIds = await this.revisions.listSkillIds(tx, revision.id);
    return {
      status: 'ok' as const,
      content: toProfileContent(revision, skillIds),
    };
  }
}

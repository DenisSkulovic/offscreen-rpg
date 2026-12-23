import type { Tx } from '@offscreen/db';
import type { ContentCheckService } from '../profiles/content-check.service.js';
import type { ProfileContent } from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';

export type RootWrite =
  | { status: 'ok'; revisionId: string }
  | { status: 'unknown-skill' | 'ambiguous-skill' }
  /** A root with this id exists: the same request is committed or in flight. */
  | { status: 'root-taken' };

/** Writes a new custom profile: root, first OWNER and revision 1. */
export class RootWritingService {
  constructor(
    private readonly profiles: Pick<
      ProfileRepository,
      'insertCustomRoot' | 'insertOwner'
    >,
    private readonly revisions: Pick<RevisionRepository, 'append'>,
    private readonly contents: Pick<ContentCheckService, 'findSkillSetRefusal'>,
  ) {}

  async write(
    tx: Tx,
    root: { profileId: string; ownerId: string; content: ProfileContent },
  ): Promise<RootWrite> {
    const { profileId, ownerId, content } = root;
    const refusal = await this.contents.findSkillSetRefusal(
      tx,
      content.skillVersionIds,
    );
    if (refusal) {
      return { status: refusal };
    }
    if (!(await this.profiles.insertCustomRoot(tx, profileId))) {
      return { status: 'root-taken' };
    }
    await this.profiles.insertOwner(tx, profileId, ownerId);
    const revisionId = await this.revisions.append(tx, {
      profileId,
      head: undefined,
      content,
      createdBy: ownerId,
    });
    return { status: 'ok', revisionId };
  }
}

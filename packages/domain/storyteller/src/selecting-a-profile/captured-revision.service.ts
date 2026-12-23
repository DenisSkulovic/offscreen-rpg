import type { Executor } from '@offscreen/db';
import { toPresentation } from '../profiles/content.mapper.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import {
  profilePinSchema,
  type ProfilePin,
} from '../schemas/storyteller.schema.js';

export interface ProfileRevisionCapture {
  profileId: string;
  revisionId: string;
  revision: number;
  name: string;
  description: string;
  body: string;
  bodySha256: string;
  presentation: Record<string, string>;
  /** Exactly the skill versions of this revision, sorted. */
  skillVersionIds: string[];
}

/**
 * Trusted reads of pinned revisions. They take no lock and check no profile
 * ownership, visibility or archive state: the consuming Story's own
 * authorization governs continued use (E1 §6).
 */
export class CapturedRevisionService {
  constructor(
    private readonly revisions: Pick<
      RevisionRepository,
      'findExact' | 'findIdByNumber' | 'listSkillIds'
    >,
  ) {}

  /**
   * One exact immutable revision; no head fallback. A missing row, or a body
   * that no longer matches its digest, is an integrity failure.
   */
  async readRevision(
    db: Executor,
    pin: ProfilePin,
  ): Promise<ProfileRevisionCapture> {
    const { profileId, revisionId } = profilePinSchema.parse(pin);
    const row = await this.revisions.findExact(db, profileId, revisionId);
    if (!row) {
      throw new Error('profile revision missing');
    }
    if (bodySha256(row.body) !== row.bodySha256) {
      throw new Error('profile revision body does not match its digest');
    }
    return {
      profileId,
      revisionId,
      revision: row.revision,
      name: row.name,
      description: row.description,
      body: row.body,
      bodySha256: row.bodySha256,
      presentation: toPresentation(row.presentation),
      skillVersionIds: await this.revisions.listSkillIds(db, row.id),
    };
  }

  /** STL-5: the pin of one revision number, or `undefined` when there is none. */
  async findPin(
    db: Executor,
    input: { profileId: string; revision: number },
  ): Promise<ProfilePin | undefined> {
    const revisionId = await this.revisions.findIdByNumber(
      db,
      input.profileId,
      input.revision,
    );
    return revisionId === undefined
      ? undefined
      : { profileId: input.profileId, revisionId };
  }
}

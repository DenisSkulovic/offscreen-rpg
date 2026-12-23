import type { Tx } from '@offscreen/db';
import { toProfileContent } from './content.mapper.js';
import {
  decideSkillSetRefusal,
  isSameContent,
  normalizeContent,
} from './content.rules.js';
import type { ProfileContent } from './profile.schema.js';
import type { RevisionRow } from './profile.types.js';
import type { RevisionRepository } from './revision.repository.js';

/** Checks content against what is stored, before a revision is written. */
export class ContentCheckService {
  constructor(
    private readonly revisions: Pick<
      RevisionRepository,
      'listSkillIds' | 'listSkillNames'
    >,
  ) {}

  /** One read; `ids` are already unique. */
  async findSkillSetRefusal(
    tx: Tx,
    ids: readonly string[],
  ): Promise<'unknown-skill' | 'ambiguous-skill' | undefined> {
    if (ids.length === 0) {
      return undefined;
    }
    return decideSkillSetRefusal(
      ids.length,
      await this.revisions.listSkillNames(tx, ids),
    );
  }

  /** Whether normalized `content` equals the head's content exactly. */
  async matchesHead(
    tx: Tx,
    head: RevisionRow,
    content: ProfileContent,
  ): Promise<boolean> {
    const skillIds = await this.revisions.listSkillIds(tx, head.id);
    return isSameContent(
      normalizeContent(toProfileContent(head, skillIds)),
      content,
    );
  }
}

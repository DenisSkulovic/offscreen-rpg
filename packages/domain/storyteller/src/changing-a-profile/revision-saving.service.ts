import type { Tx } from '@offscreen/db';
import type { ContentCheckService } from '../profiles/content-check.service.js';
import { toProfileContent } from '../profiles/content.mapper.js';
import { normalizeContent } from '../profiles/content.rules.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import {
  mutationScopeSchema,
  profileContentSchema,
  uuidSchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import type { MutationResult, RevisionRow } from '../profiles/profile.types.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { canEdit } from '../profiles/sharing.rules.js';
import { decideExpectedHead } from './mutation.rules.js';
import type { ProfileMutationService } from './profile-mutation.service.js';

interface SaveProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  /** Opaque revision id the editor last saw; compared with the head. */
  expectedRevisionId: string;
  content: ProfileContent;
}

interface RestoreProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  expectedRevisionId: string;
  /** The historical revision whose content is appended as a new revision. */
  sourceRevisionId: string;
}

interface RevisionWrite {
  profileId: string;
  head: RevisionRow;
  content: ProfileContent;
  createdBy: string;
}

/** Appends revisions to a profile, each after a compare-and-swap on its head. */
export class RevisionSavingService {
  constructor(
    private readonly mutations: ProfileMutationService,
    private readonly revisions: Pick<
      RevisionRepository,
      'findHead' | 'findExact' | 'listSkillIds' | 'append'
    >,
    private readonly contents: ContentCheckService,
  ) {}

  async save(input: SaveProfileInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const expected = uuidSchema.parse(input.expectedRevisionId);
    const content = normalizeContent(profileContentSchema.parse(input.content));
    const digest = requestDigest('save', {
      profileId: base.profileId,
      expectedRevisionId: expected,
      content,
    });
    return this.mutations.mutate(
      { ...input, ...base, action: 'save', digest, allow: canEdit },
      async (tx) => {
        const found = await this.findExpectedHead(tx, base.profileId, expected);
        if (found.status !== 'current') {
          return found;
        }
        return this.appendChanged(tx, {
          profileId: base.profileId,
          head: found.head,
          content,
          createdBy: input.actorId,
        });
      },
    );
  }

  /** Restore appends the old content as a new revision; history is never rewritten. */
  async restore(input: RestoreProfileInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const expected = uuidSchema.parse(input.expectedRevisionId);
    const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
    const digest = requestDigest('restore', {
      profileId: base.profileId,
      expectedRevisionId: expected,
      sourceRevisionId,
    });
    return this.mutations.mutate(
      { ...input, ...base, action: 'restore', digest, allow: canEdit },
      async (tx) => {
        const found = await this.findExpectedHead(tx, base.profileId, expected);
        if (found.status !== 'current') {
          return found;
        }
        const source = await this.revisions.findExact(
          tx,
          base.profileId,
          sourceRevisionId,
        );
        if (!source) {
          return { status: 'revision-not-found' };
        }
        // Appends even when the restored content equals the head.
        return this.appendMountable(tx, {
          profileId: base.profileId,
          head: found.head,
          content: await this.readContent(tx, source),
          createdBy: input.actorId,
        });
      },
    );
  }

  private async findExpectedHead(tx: Tx, profileId: string, expected: string) {
    const head = await this.revisions.findHead(tx, profileId);
    return decideExpectedHead(head, expected);
  }

  private async readContent(tx: Tx, row: RevisionRow) {
    const skillIds = await this.revisions.listSkillIds(tx, row.id);
    return normalizeContent(toProfileContent(row, skillIds));
  }

  /** A fully identical save returns the head without a new revision. */
  private async appendChanged(tx: Tx, write: RevisionWrite) {
    const refusal = await this.contents.findSkillSetRefusal(
      tx,
      write.content.skillVersionIds,
    );
    if (refusal) {
      return { status: refusal };
    }
    if (await this.contents.matchesHead(tx, write.head, write.content)) {
      return { status: 'ok' as const, revisionId: write.head.id };
    }
    return this.append(tx, write);
  }

  private async appendMountable(tx: Tx, write: RevisionWrite) {
    const refusal = await this.contents.findSkillSetRefusal(
      tx,
      write.content.skillVersionIds,
    );
    return refusal ? { status: refusal } : this.append(tx, write);
  }

  private async append(tx: Tx, write: RevisionWrite) {
    const revisionId = await this.revisions.append(tx, write);
    return { status: 'ok' as const, revisionId };
  }
}

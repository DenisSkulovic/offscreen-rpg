import type { SkillService } from '@offscreen/agents/skills';
import type { Db, Tx } from '@offscreen/db';
import type { MemberRole } from '../db/tables/index.js';
import { toProfileContent } from '../profiles/content.mapper.js';
import {
  decideSkillSetRefusal,
  isHeadContent,
  normalizeContent,
} from '../profiles/content.rules.js';
import {
  decideExpectedHead,
  decideReplay,
  decideRollback,
  dropsOwner,
} from '../profiles/mutation.rules.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import {
  mutationScopeSchema,
  profileContentSchema,
  uuidSchema,
  visibilityChangeSchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type {
  MutationResult,
  ProfileRoot,
  Refusal,
  RevisionRow,
} from '../profiles/profile.types.js';
import type { ReceiptRepository } from '../profiles/receipt.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { Rollback } from '../profiles/rollback.errors.js';
import {
  accessOf,
  canChangeVisibility,
  canEdit,
  canManage,
  type ProfileAccess,
} from '../profiles/sharing.rules.js';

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

interface RemoveProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
}

type SetProfileMemberInput = RemoveProfileMemberInput & { role: MemberRole };

interface SetProfileArchivedInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  isArchived: boolean;
}

type SetProfileVisibilityInput = {
  actorId: string;
  profileId: string;
  requestKey: string;
} & ({ isPublic: true; expectedRevisionId: string } | { isPublic: false });

interface ProfileMutation {
  actorId: string;
  profileId: string;
  action: string;
  requestKey: string;
  digest: string;
  allow: (access: ProfileAccess) => boolean;
}

/** The operation's own check and writes, under the root lock. */
type ApplyMutation = (
  tx: Tx,
  root: ProfileRoot,
) => Promise<{ status: 'ok'; revisionId: string | null } | Refusal>;

/**
 * Every change of an existing profile: revisions, members, and archive and
 * public state. Revisions are appended after a compare-and-swap on the head.
 * Several equal owners may manage a profile; the last one stays.
 */
export class ProfileChangeService {
  constructor(
    private readonly profiles: Pick<
      ProfileRepository,
      | 'lock'
      | 'findRole'
      | 'hasOtherOwner'
      | 'saveMember'
      | 'deleteMember'
      | 'setArchived'
      | 'setPublic'
    >,
    private readonly revisions: Pick<
      RevisionRepository,
      'findHead' | 'findExact' | 'listSkillIds' | 'append'
    >,
    private readonly receipts: ReceiptRepository,
    private readonly skills: Pick<SkillService, 'listNames'>,
  ) {}

  async save(db: Db, input: SaveProfileInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const expected = uuidSchema.parse(input.expectedRevisionId);
    const content = normalizeContent(profileContentSchema.parse(input.content));
    const digest = requestDigest('save', {
      profileId: base.profileId,
      expectedRevisionId: expected,
      content,
    });
    return this.mutate(
      db,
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
  async restore(db: Db, input: RestoreProfileInput): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const expected = uuidSchema.parse(input.expectedRevisionId);
    const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
    const digest = requestDigest('restore', {
      profileId: base.profileId,
      expectedRevisionId: expected,
      sourceRevisionId,
    });
    return this.mutate(
      db,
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

  async setMember(
    db: Db,
    input: SetProfileMemberInput,
  ): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('set-member', {
      profileId: base.profileId,
      targetUserId: input.targetUserId,
      role: input.role,
    });
    return this.mutate(
      db,
      { ...input, ...base, action: 'set-member', digest, allow: canManage },
      async (tx) => {
        const target = { ...base, userId: input.targetUserId };
        if (await this.isLastOwner(tx, target, input.role)) {
          return { status: 'last-owner' };
        }
        await this.profiles.saveMember(tx, {
          profileId: base.profileId,
          userId: input.targetUserId,
          role: input.role,
        });
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /** Removal deletes the current membership. */
  async removeMember(
    db: Db,
    input: RemoveProfileMemberInput,
  ): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('remove-member', {
      profileId: base.profileId,
      targetUserId: input.targetUserId,
    });
    return this.mutate(
      db,
      { ...input, ...base, action: 'remove-member', digest, allow: canManage },
      async (tx) => {
        const target = { ...base, userId: input.targetUserId };
        if (await this.isLastOwner(tx, target, null)) {
          return { status: 'last-owner' };
        }
        await this.profiles.deleteMember(
          tx,
          base.profileId,
          input.targetUserId,
        );
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /** Reversible owner action; revisions, members and pins are retained. */
  async setArchived(
    db: Db,
    input: SetProfileArchivedInput,
  ): Promise<MutationResult> {
    const base = mutationScopeSchema.parse(input);
    const digest = requestDigest('availability', {
      profileId: base.profileId,
      isArchived: input.isArchived,
    });
    return this.mutate(
      db,
      { ...input, ...base, action: 'availability', digest, allow: canManage },
      async (tx) => {
        await this.profiles.setArchived(tx, base.profileId, input.isArchived);
        return { status: 'ok', revisionId: null };
      },
    );
  }

  /**
   * Live public read of an active custom profile, set by an owner. Enabling
   * compares the expected revision with the head under the root lock, so an
   * unseen concurrent save is never exposed.
   */
  async setVisibility(
    db: Db,
    input: SetProfileVisibilityInput,
  ): Promise<MutationResult> {
    const { actorId, profileId, requestKey, ...rest } = input;
    const base = mutationScopeSchema.parse({ profileId, requestKey });
    const change = visibilityChangeSchema.parse(rest);
    const digest = requestDigest('visibility', {
      profileId: base.profileId,
      ...change,
    });
    return this.mutate(
      db,
      {
        actorId,
        ...base,
        action: 'visibility',
        digest,
        allow: canChangeVisibility,
      },
      async (tx) => {
        let revisionId: string | null = null;
        if (change.isPublic) {
          const found = decideExpectedHead(
            await this.revisions.findHead(tx, base.profileId),
            change.expectedRevisionId,
          );
          if (found.status !== 'current') {
            return found;
          }
          revisionId = found.head.id;
        }
        await this.profiles.setPublic(tx, base.profileId, change.isPublic);
        return { status: 'ok', revisionId };
      },
    );
  }

  /**
   * The shared shape of every mutation of an existing profile, in this order:
   * root lock, current authority, receipt, the operation, its receipt.
   */
  private async mutate(
    db: Db,
    mutation: ProfileMutation,
    apply: ApplyMutation,
  ): Promise<MutationResult> {
    return db
      .transaction(async (tx): Promise<MutationResult> => {
        const root = await this.lockAuthorized(tx, mutation);
        if (!root) {
          return { status: 'not-available' };
        }
        // A lost acknowledgement retried by a still-authorized caller succeeds.
        const receipt = await this.receipts.find(
          tx,
          this.toReceiptKey(mutation),
        );
        if (receipt) {
          return decideReplay(receipt, mutation.digest);
        }
        const outcome = await apply(tx, root);
        if (outcome.status !== 'ok') {
          return outcome;
        }
        return this.recordReceipt(tx, mutation, outcome.revisionId);
      })
      .catch(decideRollback);
  }

  /**
   * Serializes on the root FOR UPDATE, then authorizes the actor's current role,
   * so no receipt content is disclosed to a caller who lost access.
   */
  private async lockAuthorized(tx: Tx, mutation: ProfileMutation) {
    const root = await this.profiles.lock(tx, mutation.profileId, 'update');
    if (!root) {
      return undefined;
    }
    const role = await this.profiles.findRole(
      tx,
      mutation.profileId,
      mutation.actorId,
    );
    return mutation.allow(accessOf(root, role)) ? root : undefined;
  }

  private toReceiptKey({
    actorId,
    profileId,
    action,
    requestKey,
  }: ProfileMutation) {
    return { actorId, profileId, action, requestKey };
  }

  /** The receipt commits with the writes; the root lock makes a loser impossible. */
  private async recordReceipt(
    tx: Tx,
    mutation: ProfileMutation,
    revisionId: string | null,
  ): Promise<MutationResult> {
    const { profileId, digest } = mutation;
    const stored = await this.receipts.insert(
      tx,
      this.toReceiptKey(mutation),
      digest,
      { profileId, revisionId },
    );
    if (!stored) {
      throw new Rollback({ status: 'operation-conflict' });
    }
    return { status: 'applied', profileId, revisionId, replayed: false };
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
    const refusal = await this.findSkillSetRefusal(tx, write.content);
    if (refusal) {
      return { status: refusal };
    }
    if (
      isHeadContent(
        write.head,
        await this.revisions.listSkillIds(tx, write.head.id),
        write.content,
      )
    ) {
      return { status: 'ok' as const, revisionId: write.head.id };
    }
    return this.append(tx, write);
  }

  private async appendMountable(tx: Tx, write: RevisionWrite) {
    const refusal = await this.findSkillSetRefusal(tx, write.content);
    return refusal ? { status: refusal } : this.append(tx, write);
  }

  private async append(tx: Tx, write: RevisionWrite) {
    const revisionId = await this.revisions.append(tx, write);
    return { status: 'ok' as const, revisionId };
  }

  private async findSkillSetRefusal(tx: Tx, content: ProfileContent) {
    const ids = content.skillVersionIds;
    return decideSkillSetRefusal(ids, await this.skills.listNames(tx, ids));
  }

  /** Callers hold the root lock. */
  private async isLastOwner(
    tx: Tx,
    target: { profileId: string; userId: string },
    next: MemberRole | null,
  ): Promise<boolean> {
    const current = await this.profiles.findRole(
      tx,
      target.profileId,
      target.userId,
    );
    return (
      dropsOwner(current, next) &&
      !(await this.profiles.hasOtherOwner(tx, target.profileId, target.userId))
    );
  }
}

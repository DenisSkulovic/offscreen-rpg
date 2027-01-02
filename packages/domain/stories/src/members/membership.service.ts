import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { issuesOf } from '../story/invalid-input.mapper.js';
import { actorSchema } from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  NOT_AVAILABLE,
  type InvalidInput,
  type NotAvailable,
} from '../story/story.types.js';
import type { MemberRepository } from './member.repository.js';
import { requireCapability, type CurrentParticipant } from './member.rules.js';
import {
  capabilitiesSchema,
  memberTargetSchema,
  participantSchema,
  type MemberTarget,
  type ParticipantQuery,
} from './participant.schema.js';

export type MemberResult =
  | { readonly kind: 'removed' | 'updated' }
  | { readonly kind: 'last-admin' }
  | NotAvailable
  | InvalidInput;

/** `sole`: nobody else is a member, so the story is the caller's to erase. */
export interface LeaveResult {
  readonly kind: 'left' | 'sole';
}

const MEMBERSHIP_PAGE = 50;

/**
 * Who may administer, read or play a story. A member change leaves the last administrator one;
 * only an account that is deleted leaves its shared stories whatever it was in them.
 */
export class MembershipService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'lock'>,
    private readonly members: Pick<
      MemberRepository,
      | 'lock'
      | 'find'
      | 'countAdmins'
      | 'countOthers'
      | 'listStoryIds'
      | 'delete'
      | 'updateCapabilities'
    >,
  ) {}

  /**
   * Locks nothing. A caller that must have the answer hold until its transaction ends locks the
   * story first, which a removal and a change of rights lock too; a snapshot reader locks
   * nothing. A refusal throws `AuthorityDenied`.
   */
  async requireCurrent(
    tx: Db | Tx,
    input: ParticipantQuery,
  ): Promise<CurrentParticipant> {
    const { storyId, userId, capability } = participantSchema.parse(input);
    return requireCapability(
      await this.members.find(tx, storyId, userId),
      capability,
    );
  }

  /** Removes a member; the last admin cannot be removed. */
  async remove(
    db: Pick<Db, 'transaction'>,
    actor: Actor,
    input: unknown,
  ): Promise<MemberResult> {
    const trusted = actorSchema.safeParse(actor);
    const parsed = memberTargetSchema.safeParse(input);
    if (!trusted.success) {
      return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
    }
    if (!parsed.success) {
      return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
    }
    return db.transaction(async (tx) => {
      const target = await this.lockTarget(tx, actor, parsed.data);
      if (!target) {
        return NOT_AVAILABLE;
      }
      if (
        target.canAdmin &&
        !(await this.hasOtherAdmin(tx, parsed.data.storyId))
      ) {
        return { kind: 'last-admin' };
      }
      await this.members.delete(tx, target.id);
      return { kind: 'removed' };
    });
  }

  /** At most a page of the account's stories that are not erased. Asks no right. */
  async listStoriesOf(db: Db | Tx, userId: string): Promise<string[]> {
    return this.members.listStoryIds(
      db,
      memberTargetSchema.shape.userId.parse(userId),
      MEMBERSHIP_PAGE,
    );
  }

  /**
   * Removes a deleted account's membership of a story that others are members of. The others are
   * counted under the story root, so of two who leave at once the second finds itself the only one.
   * Asks no right.
   */
  async leaveShared(
    db: Pick<Db, 'transaction'>,
    input: MemberTarget,
  ): Promise<LeaveResult> {
    const { storyId, userId } = memberTargetSchema.parse(input);
    return db.transaction(async (tx) => {
      const member = await this.lockLeaver(tx, storyId, userId);
      if (!member) {
        return { kind: 'left' };
      }
      if ((await this.members.countOthers(tx, storyId, userId)) === 0) {
        return { kind: 'sole' };
      }
      await this.members.delete(tx, member.id);
      return { kind: 'left' };
    });
  }

  /** Sets a member's three capabilities; the last admin cannot lose `can_admin`. */
  async setCapabilities(
    db: Pick<Db, 'transaction'>,
    actor: Actor,
    input: unknown,
  ): Promise<MemberResult> {
    const trusted = actorSchema.safeParse(actor);
    const parsed = capabilitiesSchema.safeParse(input);
    if (!trusted.success) {
      return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
    }
    if (!parsed.success) {
      return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
    }
    const change = parsed.data;
    return db.transaction(async (tx) => {
      const target = await this.lockTarget(tx, actor, change);
      if (!target) {
        return NOT_AVAILABLE;
      }
      if (
        target.canAdmin &&
        !change.canAdmin &&
        !(await this.hasOtherAdmin(tx, change.storyId))
      ) {
        return { kind: 'last-admin' };
      }
      await this.members.updateCapabilities(tx, target.id, change);
      return { kind: 'updated' };
    });
  }

  /**
   * Story root FOR NO KEY UPDATE (the row is never deleted or re-keyed, so FK key-share
   * writers elsewhere do not conflict), then the actor's member row (current admin authority,
   * re-read under the lock), then the target's member row FOR UPDATE. Every administrative
   * member change holds the story root, so two such calls cannot deadlock on member rows;
   * a repeated request only share-locks a member row.
   */
  private async lockTarget(
    tx: Tx,
    actor: Actor,
    { storyId, userId }: MemberTarget,
  ) {
    if (!(await this.stories.lock(tx, storyId, 'no key update'))) {
      return undefined;
    }
    const admin = await this.members.lock(tx, storyId, actor.userId, 'update');
    if (!admin?.canAdmin) {
      return undefined;
    }
    return userId === actor.userId
      ? admin
      : await this.members.lock(tx, storyId, userId, 'update');
  }

  /** Story root, then the member row, as every member change. None of an erased story. */
  private async lockLeaver(tx: Tx, storyId: string, userId: string) {
    const root = await this.stories.lock(tx, storyId, 'no key update');
    if (!root || root.erasedAt) {
      return undefined;
    }
    return await this.members.lock(tx, storyId, userId, 'update');
  }

  /** Whether an admin other than the (admin) target remains. */
  private async hasOtherAdmin(tx: Tx, storyId: string): Promise<boolean> {
    return (await this.members.countAdmins(tx, storyId)) > 1;
  }
}

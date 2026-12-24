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

/** Who may administer, read or play a story. The last administrator stays one. */
export class MembershipService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'lock'>,
    private readonly members: Pick<
      MemberRepository,
      'lock' | 'find' | 'countAdmins' | 'delete' | 'updateCapabilities'
    >,
  ) {}

  /**
   * Serialization point for every model-facing read (R1-10): the member row is read
   * `FOR SHARE` (no story-root lock), so a committed removal is seen by every later
   * check and an in-flight check makes a removal wait. A refusal throws `AuthorityDenied`.
   */
  async requireCurrentLocked(
    tx: Tx,
    input: ParticipantQuery,
  ): Promise<CurrentParticipant> {
    const { storyId, userId, capability } = participantSchema.parse(input);
    return requireCapability(
      await this.members.lock(tx, storyId, userId, 'share'),
      capability,
    );
  }

  /**
   * The same check without a row lock, for a `REPEATABLE READ` snapshot that must not hold
   * locks while it waits or matches (CHANGE "Read fence"). Authority is enforced by the
   * locking effect transaction before any result returns.
   */
  async requireCurrent(
    tx: Tx,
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
   * read checks only share-lock member rows.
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

  /** Whether an admin other than the (admin) target remains. */
  private async hasOtherAdmin(tx: Tx, storyId: string): Promise<boolean> {
    return (await this.members.countAdmins(tx, storyId)) > 1;
  }
}

import type { Tx } from '@offscreen/db';
import { requireCapability, type CurrentParticipant } from './member.rules.js';
import type { MemberRepository } from './member.repository.js';
import {
  participantSchema,
  type ParticipantQuery,
} from './participant.schema.js';

/** Checks a current participant's capability; a refusal throws `AuthorityDenied`. */
export class ParticipantService {
  constructor(
    private readonly members: Pick<MemberRepository, 'lock' | 'find'>,
  ) {}

  /**
   * Serialization point for every model-facing read (R1-10): the member row is read
   * `FOR SHARE` (no story-root lock), so a committed removal is seen by every later
   * check and an in-flight check makes a removal wait.
   */
  async requireCurrent(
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
  async readCurrent(
    tx: Tx,
    input: ParticipantQuery,
  ): Promise<CurrentParticipant> {
    const { storyId, userId, capability } = participantSchema.parse(input);
    return requireCapability(
      await this.members.find(tx, storyId, userId),
      capability,
    );
  }
}

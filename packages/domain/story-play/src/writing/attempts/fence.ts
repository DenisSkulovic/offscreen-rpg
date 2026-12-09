import { and, eq } from 'drizzle-orm';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../../db/tables/index.js';

export interface FenceIdentity {
  readonly storyId: string;
  readonly userId: string;
  readonly attemptId: string;
  /** The exact executor the attempt was handed to; never empty. */
  readonly executorRef: string;
}

export interface FenceGrant {
  readonly memberId: string;
  readonly admissionId: string;
  readonly attemptId: string;
  readonly ordinal: number;
}

export type Fence = (tx: Tx) => Promise<FenceGrant>;

/**
 * The write fence of one attempt (CHANGE "Fence"). Inside the writer's transaction
 * it takes the member row `FOR SHARE` (`can_play`), then the attempt row
 * `FOR NO KEY UPDATE`, which must be `running`, belong to the story, carry the exact
 * `executor_ref` and have no erasure pending (`erasure_pending_at` null: once content is
 * erased the attempt does no new work); otherwise it throws `AuthorityDenied`, with no
 * distinction between an absent member, a missing capability, a sealed attempt, a pending
 * erasure and a foreign executor. `FOR NO KEY UPDATE` does not conflict with the `FOR KEY SHARE` that
 * foreign-key inserts referencing the attempt take. The locks last until the
 * caller's transaction ends.
 */
export function createFence(identity: FenceIdentity): Fence {
  if (identity.executorRef.length === 0) {
    throw new RangeError('executorRef must not be empty');
  }
  return async (tx) => {
    const participant = await requireCurrentParticipant(tx, {
      storyId: identity.storyId,
      userId: identity.userId,
      capability: 'play',
    });
    const [attempt] = await tx
      .select({
        id: storyPlayAttempt.id,
        admissionId: storyPlayAttempt.admissionId,
        ordinal: storyPlayAttempt.ordinal,
        status: storyPlayAttempt.status,
        executorRef: storyPlayAttempt.executorRef,
        erasurePendingAt: storyPlayAttempt.erasurePendingAt,
      })
      .from(storyPlayAttempt)
      .innerJoin(
        storyPlayAdmission,
        eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
      )
      .where(
        and(
          eq(storyPlayAttempt.id, identity.attemptId),
          eq(storyPlayAdmission.storyId, identity.storyId),
        ),
      )
      .for('no key update', { of: storyPlayAttempt });
    if (
      !attempt ||
      attempt.status !== 'running' ||
      attempt.executorRef !== identity.executorRef ||
      attempt.erasurePendingAt
    ) {
      throw new AuthorityDenied();
    }
    return {
      memberId: participant.memberId,
      admissionId: attempt.admissionId,
      attemptId: attempt.id,
      ordinal: attempt.ordinal,
    };
  };
}

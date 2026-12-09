import { and, eq } from 'drizzle-orm';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../../db/tables/index.js';
import type { FenceGrant, FenceIdentity } from './fence.js';

export type ReadFence = (tx: Tx) => Promise<FenceGrant>;

/**
 * The read fence of CHANGE "Read fence": member row `FOR SHARE` (`can_play`), then the
 * attempt row `FOR SHARE`, `running` with the exact `executor_ref` and no erasure pending.
 * Held only for short
 * statements and never during matching; it never locks the story root, a collection root
 * or a grant row. Any failure is `AuthorityDenied`.
 */
export function createReadFence(identity: FenceIdentity): ReadFence {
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
      .for('share', { of: storyPlayAttempt });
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

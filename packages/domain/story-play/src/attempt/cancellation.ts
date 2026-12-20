import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { mayPlay } from '../commands/story.js';
import { storyAttempt } from '../db/tables/progression.js';
import type { AttemptContext } from './context.js';

/**
 * SP-207: whether the attempt may still send and continue: it is `running` with no cancellation
 * request and its actor may play. It only reads. The dispatch and settlement transactions of a
 * model call call it under the story root lock (`admit`), so a revocation or erasure committed
 * first is seen; an unlocked caller sees the committed state of the moment.
 */
export async function attemptAdmitted(
  tx: Tx,
  context: AttemptContext,
): Promise<boolean> {
  const [row] = await tx
    .select({
      state: storyAttempt.state,
      requested: storyAttempt.cancelRequestedAt,
    })
    .from(storyAttempt)
    .where(eq(storyAttempt.id, context.attemptId));
  if (row?.state !== 'running' || row.requested !== null) {
    return false;
  }
  return mayPlay(tx, { userId: context.actorId }, context.storyId);
}

/**
 * SP-64, SP-131: the attempt is asked to stop when erasure recorded a request on it, its row is no
 * longer `running` (fencing, or an end elsewhere) or when the participant may no longer play (revocation).
 */
export async function cancelRequested(
  db: Db,
  context: AttemptContext,
): Promise<boolean> {
  return !(await db.transaction((tx) => attemptAdmitted(tx, context)));
}

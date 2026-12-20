import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { mayPlay } from '../commands/story.js';
import { storyAttempt } from '../db/tables/progression.js';
import type { AttemptContext } from './context.js';

/**
 * SP-64, SP-131: the attempt is asked to stop when erasure recorded a request on it, its row is no
 * longer `running` (fencing, or an end elsewhere) or when the participant may no longer play (revocation).
 */
export async function cancelRequested(
  db: Db,
  context: AttemptContext,
): Promise<boolean> {
  const [row] = await db
    .select({
      state: storyAttempt.state,
      requested: storyAttempt.cancelRequestedAt,
    })
    .from(storyAttempt)
    .where(eq(storyAttempt.id, context.attemptId));
  if (row?.state !== 'running' || row.requested !== null) {
    return true;
  }
  const playing = await db.transaction((tx) =>
    mayPlay(tx, { userId: context.actorId }, context.storyId),
  );
  return !playing;
}

/** Whether erasure recorded a cancellation request on the attempt; read in the caller's transaction. */
export async function cancelRequestedUnderLock(
  tx: Tx,
  attemptId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ requested: storyAttempt.cancelRequestedAt })
    .from(storyAttempt)
    .where(eq(storyAttempt.id, attemptId));
  return (row?.requested ?? null) !== null;
}

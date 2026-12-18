import { eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { mayPlay } from '../commands/story.js';
import { storyAttempt } from '../db/tables/progression.js';
import type { AttemptContext } from './context.js';

/**
 * SP-64, SP-131: the attempt is asked to stop when its row is no longer `running` (erasure marks
 * it `failed` with `cancelled`) or when the participant may no longer play (revocation).
 */
export async function cancelRequested(
  db: Db,
  context: AttemptContext,
): Promise<boolean> {
  const [row] = await db
    .select({ state: storyAttempt.state })
    .from(storyAttempt)
    .where(eq(storyAttempt.id, context.attemptId));
  if (row?.state !== 'running') {
    return true;
  }
  const playing = await db.transaction((tx) =>
    mayPlay(tx, { userId: context.actorId }, context.storyId),
  );
  return !playing;
}

import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { storyPlayAttempt, type AttemptStatus } from '../db/tables.js';

/**
 * Inserts the next attempt of an admission as `running` with no executor yet (start
 * pending): the fence refuses it until the executor is recorded. The partial unique
 * index `story_play_attempt_one_live_key` rejects a second `running` or `sealed`
 * attempt. A `prepared-opening` admission never has one; callers must not ask.
 */
export async function insertAttempt(
  tx: Tx,
  admissionId: string,
  ordinal: number,
): Promise<string> {
  const id = randomUUID();
  await tx.insert(storyPlayAttempt).values({
    id,
    admissionId,
    ordinal,
    status: 'running',
  });
  return id;
}

/** The newest attempt of an admission, locked `FOR NO KEY UPDATE` (root, member, then attempt). */
export async function lockLatestAttempt(
  tx: Tx,
  admissionId: string,
): Promise<{ id: string; ordinal: number; status: AttemptStatus } | undefined> {
  const [row] = await tx
    .select({
      id: storyPlayAttempt.id,
      ordinal: storyPlayAttempt.ordinal,
      status: storyPlayAttempt.status,
    })
    .from(storyPlayAttempt)
    .where(eq(storyPlayAttempt.admissionId, admissionId))
    .orderBy(desc(storyPlayAttempt.ordinal))
    .limit(1)
    .for('no key update');
  return row;
}

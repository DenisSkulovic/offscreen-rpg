import { desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPlayAttempt, type AttemptStatus } from '../../db/tables/index.js';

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

import { and, eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import { storyToolCall } from '../db/tables/records.js';

/** One tool call's recorded row, read by its effect key `(attempt, key)` (SP-57). */
export async function recordedToolCall(
  db: Executor,
  attemptId: string,
  effectKey: string,
) {
  const [row] = await db
    .select()
    .from(storyToolCall)
    .where(
      and(
        eq(storyToolCall.attemptId, attemptId),
        eq(storyToolCall.effectKey, effectKey),
      ),
    );
  return row;
}

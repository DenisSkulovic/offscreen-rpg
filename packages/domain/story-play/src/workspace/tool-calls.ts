import { and, eq, inArray } from 'drizzle-orm';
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

/** Records the calls a turn reports as never run; a call already recorded stays as it is. */
export async function recordNotInvoked(
  db: Executor,
  scope: { storyId: string; attemptId: string },
  calls: readonly { effectKey: string; tool: string; inputDigest: string }[],
): Promise<void> {
  const { storyId, attemptId } = scope;
  if (calls.length === 0) {
    return;
  }
  const existing = await db
    .select({ key: storyToolCall.effectKey })
    .from(storyToolCall)
    .where(
      and(
        eq(storyToolCall.attemptId, attemptId),
        inArray(
          storyToolCall.effectKey,
          calls.map((c) => c.effectKey),
        ),
      ),
    );
  const known = new Set(existing.map((r) => r.key));
  const fresh = calls.filter((c) => !known.has(c.effectKey));
  if (fresh.length > 0) {
    await db.insert(storyToolCall).values(
      fresh.map((c) => ({
        storyId,
        attemptId,
        effectKey: c.effectKey,
        tool: c.tool,
        inputDigest: c.inputDigest,
        state: 'not_invoked',
      })),
    );
  }
}

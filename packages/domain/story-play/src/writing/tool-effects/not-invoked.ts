import { sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';

export interface NotInvokedEffect {
  readonly effectKey: string;
  readonly toolName: string;
  readonly toolVersion: string;
  readonly inputDigest: string;
  readonly effectiveInputDigest: string;
}

/**
 * Records the effect keys a turn reserved and never invoked (DUR §7.3), under the attempt row
 * lock of the same executor, on a `running` or `sealed` attempt. An existing key is untouched.
 */
export async function recordNotInvoked(
  db: Db,
  input: {
    readonly attemptId: string;
    readonly executorRef: string;
    readonly effects: readonly NotInvokedEffect[];
  },
): Promise<void> {
  if (input.effects.length === 0) {
    return;
  }
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{
      status: string;
      executor_ref: string | null;
    }>(sql`
      select status, executor_ref from story_play_attempt
      where id = ${input.attemptId} for no key update`);
    const attempt = rows[0];
    if (
      attempt === undefined ||
      attempt.executor_ref !== input.executorRef ||
      (attempt.status !== 'running' && attempt.status !== 'sealed')
    ) {
      throw new AuthorityDenied();
    }
    for (const effect of input.effects) {
      await tx.execute(sql`
        insert into story_play_tool_effect
          (attempt_id, effect_key, ordinal, tool_name, tool_version, input_digest,
           effective_input_digest, status)
        select ${input.attemptId}, ${effect.effectKey}, coalesce(max(ordinal), 0) + 1,
               ${effect.toolName}, ${effect.toolVersion}, ${effect.inputDigest},
               ${effect.effectiveInputDigest}, 'not_invoked'
        from story_play_tool_effect where attempt_id = ${input.attemptId}
        on conflict (attempt_id, effect_key) do nothing`);
    }
  });
}

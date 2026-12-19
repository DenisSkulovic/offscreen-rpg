// The Usage side of the specification harness: the supplier's late evidence for a held call
// (SP-110, SP-115) and a clearance that stays pending until released (SP-80, SP-82). Both go
// through Usage's operations; nothing here writes Usage's tables except the flag a hold raises.
import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import { resolveAttempt } from '@offscreen/usage/administration';
import { financeTransaction } from '@offscreen/usage/composition';

type Sql = (
  text: string,
  params?: readonly unknown[],
) => Promise<readonly Record<string, unknown>[]>;

async function usageAttemptOf(
  sql: Sql,
  attemptId: string,
  call: number | null,
): Promise<string> {
  const rows =
    call === null
      ? await sql(
          `select u.id from story_attempt a
             join usage_attempt u on u.operation_id = a.operation_id
            where a.id = $1 order by u.created_at desc limit 1`,
          [attemptId],
        )
      : await sql(
          `select u.id from story_model_call c
             join story_attempt a on a.id = c.attempt_id
             join usage_attempt u on u.operation_id = a.operation_id
              and u.id = c.physical_attempt_key::uuid
            where c.attempt_id = $1 and c.ordinal = $2`,
          [attemptId, call],
        );
  const id = rows[0]?.id;
  if (typeof id !== 'string') {
    throw new Error(`harness: attempt ${attemptId} has no Usage attempt`);
  }
  return id;
}

/** Delivers the supplier's late evidence for one model call as an operator resolution. */
export async function deliverEvidence(
  owner: Db,
  sql: Sql,
  attemptId: string,
  call: number,
  outcome: 'settled' | 'released',
): Promise<void> {
  const usageAttempt = await usageAttemptOf(sql, attemptId, call);
  const result = await financeTransaction(owner, (tx, fin) =>
    resolveAttempt(tx, fin, {
      attemptId: usageAttempt,
      outcome:
        outcome === 'settled'
          ? {
              kind: 'charged',
              costUsd: '0.000123',
              effectId: `late-${randomUUID()}`,
            }
          : { kind: 'not_charged', effectId: `late-${randomUUID()}` },
      operatorId: 'harness',
      reason: 'the supplier delivered its evidence late',
    }),
  );
  if (result.status !== 'committed' || 'reason' in result.value) {
    throw new Error(`harness evidence: ${JSON.stringify(result)}`);
  }
}

/** Raises Usage's unresolved flag on the attempt's latest Usage attempt, and resolves it on release. */
export async function holdClearance(
  sql: Sql,
  attemptId: string,
): Promise<{ release(): Promise<void> }> {
  const usageAttempt = await usageAttemptOf(sql, attemptId, null);
  await sql(
    `insert into usage_flag (attempt_id, kind) values ($1, 'unknown_outcome')
       on conflict (attempt_id, kind) do update set resolved_at = null, resolved_by = null, reason = null`,
    [usageAttempt],
  );
  return {
    async release() {
      await sql(
        `update usage_flag set resolved_at = now(), resolved_by = 'harness', reason = 'released'
          where attempt_id = $1 and kind = 'unknown_outcome' and resolved_at is null`,
        [usageAttempt],
      );
    },
  };
}

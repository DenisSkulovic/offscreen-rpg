// The Usage side of the specification harness: the supplier's late evidence for a held call
// (SP-110, SP-115) and a clearance that stays pending until released (SP-80, SP-82). Both go
// through Usage's operations; nothing here writes Usage's tables except the flag a hold raises.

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
          `select u.id from model_call c
             join story_attempt a on a.operation_id = c.operation_id
             join usage_attempt u on u.id = c.usage_attempt_id
            where a.id = $1 and c.ordinal = $2`,
          [attemptId, call],
        );
  const id = rows[0]?.id;
  if (typeof id !== 'string') {
    throw new Error(`harness: attempt ${attemptId} has no Usage attempt`);
  }
  return id;
}

/** Acknowledges the flag that holds one model call, as an operator's evidence does. */
export async function deliverEvidence(
  sql: Sql,
  attemptId: string,
  call: number,
): Promise<void> {
  const usageAttempt = await usageAttemptOf(sql, attemptId, call);
  await sql(
    `update usage_flag set resolved_at = now(), resolved_by = 'harness', reason = 'evidence'
      where attempt_id = $1 and resolved_at is null`,
    [usageAttempt],
  );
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

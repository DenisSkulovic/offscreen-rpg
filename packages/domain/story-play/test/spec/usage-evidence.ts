// The Usage side of the specification harness: work of the attempt's operation that stays open until
// released (SP-80, SP-82).

type Sql = (
  text: string,
  params?: readonly unknown[],
) => Promise<readonly Record<string, unknown>[]>;

/** Adds a reservation of nothing to the attempt's operation, and releases it on demand. */
export async function holdClearance(
  sql: Sql,
  attemptId: string,
): Promise<{ release(): Promise<void> }> {
  const [held] = await sql(
    `insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state)
     select gen_random_uuid(), l.operation_id, 'harness-hold', l.source, l.provider, l.item, 0, 'reserved'
       from story_attempt a join usage_allocation l on l.operation_id = a.operation_id
      where a.id = $1 limit 1 returning id`,
    [attemptId],
  );
  if (held === undefined) {
    throw new Error(`harness: attempt ${attemptId} has no Usage allocation`);
  }
  return {
    async release() {
      await sql(`update usage_attempt set state = 'released' where id = $1`, [
        held.id,
      ]);
    },
  };
}

/** Adds a call sent under the attempt's execution whose reply was never settled. */
export async function leaveCallOpen(
  sql: Sql,
  attemptId: string,
): Promise<void> {
  await sql(
    `with paid as (
       insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state, authorized_at)
       select gen_random_uuid(), l.operation_id, 'harness-open', l.source, l.provider, l.item, 0, 'authorized', now()
         from story_attempt a join usage_allocation l on l.operation_id = a.operation_id
        where a.id = $1 limit 1 returning id, operation_id)
     insert into model_call (id, operation_id, ordinal, scope_id, deadline, input_text_id, reservation_key, usage_attempt_id, state)
     select gen_random_uuid(), c.operation_id, 99, c.scope_id, c.deadline, c.input_text_id, 'harness-open', paid.id, 'authorized'
       from model_call c join paid on paid.operation_id = c.operation_id where c.ordinal = 1`,
    [attemptId],
  );
}

export async function openCalls(
  sql: Sql,
  attemptId: string,
): Promise<readonly string[]> {
  const rows = await sql(
    `select c.reservation_key as key from model_call c join story_attempt a on a.operation_id = c.operation_id
      where a.id = $1 and c.state = 'authorized'
     union select u.attempt_key from usage_attempt u join story_attempt a on a.operation_id = u.operation_id
      where a.id = $1 and u.state = 'authorized'`,
    [attemptId],
  );
  return rows.map((row) => String(row.key));
}

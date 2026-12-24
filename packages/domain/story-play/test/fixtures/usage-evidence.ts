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

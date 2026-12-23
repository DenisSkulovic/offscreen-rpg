import type { Executor, Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import { storedText } from './stored-text.table.js';
import type { ChainRow, NewStoredText, StoredBaseRow } from './store.types.js';

const textArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::text[]`;

/** Every statement on `text_scope` and `stored_text`, on the caller's executor or transaction. */
export class StoredTextRepository {
  async insertScope(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(
      sql`insert into text_scope (id) values (${scopeId}) on conflict do nothing`,
    );
  }

  /** Whether the scope is erased; a scope never written is not. */
  async isScopeErased(executor: Executor, scopeId: string): Promise<boolean> {
    const { rows } = await executor.execute<{ erased: boolean }>(
      sql`select erased_at is not null as erased from text_scope where id = ${scopeId}`,
    );
    return rows[0]?.erased ?? false;
  }

  /** Marks the scope erased, creating it if needed. */
  async markScopeErased(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(sql`
    insert into text_scope (id, erased_at) values (${scopeId}, now())
    on conflict (id) do update set erased_at = excluded.erased_at
    where text_scope.erased_at is null`);
  }

  /** Removes the frame and base of every live text of the scope. */
  async removeContent(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(sql`
    update stored_text set payload = null, base_id = null, erased_at = now()
    where scope_id = ${scopeId} and erased_at is null`);
  }

  /** The earliest stored live text of each digest (by creation, then id). */
  async findByDigests(
    executor: Executor,
    scopeId: string,
    digests: readonly string[],
  ) {
    const { rows } = await executor.execute<{
      digest: string;
      id: string;
    }>(sql`
    select distinct on (digest) digest, id from stored_text
    where scope_id = ${scopeId} and erased_at is null and digest = any(${textArray(digests)})
    order by digest, created_at, id`);
    return rows;
  }

  /**
   * The live texts of the scope among `ids`, with their live dependents. No row lock: the caller's
   * lock serializes every writer and eraser of the scope.
   */
  async findLiveBases(tx: Tx, scopeId: string, ids: readonly string[]) {
    const { rows } = await tx.execute<StoredBaseRow>(sql`
    select b.id, b.digest, b.depth, b.chain_bytes,
      (select count(*) from stored_text d
        where d.scope_id = b.scope_id and d.base_id = b.id and d.erased_at is null) as live_dependents
    from stored_text b
    where b.scope_id = ${scopeId} and b.erased_at is null
      and b.id = any(${sql.param(ids)}::uuid[])`);
    return rows;
  }

  /** One recursive statement: the chain rows of each found id up to `maxRows`, root first. */
  async findChains(
    executor: Executor,
    scopeId: string,
    { ids, maxRows }: { ids: readonly string[]; maxRows: number },
  ) {
    const { rows } = await executor.execute<ChainRow>(sql`
    with recursive c(target, id, digest, base_id, encoding, payload, erased_at, lvl) as (
      select t.id, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, 0
      from stored_text t
      where t.scope_id = ${scopeId} and t.id = any(${sql.param([...ids])}::uuid[])
      union all
      select c.target, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, c.lvl + 1
      from c join stored_text t on t.scope_id = ${scopeId} and t.id = c.base_id
      where c.lvl < ${maxRows - 1}
    )
    select target, id, digest, base_id, encoding, payload, erased_at
    from c order by target, lvl desc`);
    return rows;
  }

  async insert(tx: Tx, rows: NewStoredText[]): Promise<void> {
    await tx.insert(storedText).values(rows);
  }
}

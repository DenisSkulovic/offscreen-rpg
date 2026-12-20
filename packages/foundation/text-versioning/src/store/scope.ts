import type { Executor, Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import { drizzleOf } from './drizzle.js';

const textArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::text[]`;

/** Whether the scope is erased; a scope never written is not. */
export async function scopeErased(
  executor: Executor,
  scopeId: string,
): Promise<boolean> {
  const { rows } = await drizzleOf(executor).execute<{ erased: boolean }>(
    sql`select erased_at is not null as erased from text_scope where id = ${scopeId}`,
  );
  return rows[0]?.erased ?? false;
}

/**
 * Marks the scope erased, creating it if needed, then removes the frame and base of every live
 * text in it (identity, digest, size, encoding and depth stay). The caller holds its lock for
 * the scope. The whole scope goes at once, so no live text keeps an erased base.
 */
export async function eraseScope(tx: Tx, scopeId: string): Promise<void> {
  await drizzleOf(tx).execute(sql`
    insert into text_scope (id, erased_at) values (${scopeId}, now())
    on conflict (id) do update set erased_at = excluded.erased_at
    where text_scope.erased_at is null`);
  await drizzleOf(tx).execute(sql`
    update stored_text set payload = null, base_id = null, erased_at = now()
    where scope_id = ${scopeId} and erased_at is null`);
}

/**
 * The live text id of each digest in the scope that has one; when several live texts share a
 * digest, the one stored first (by creation, then id).
 */
export async function liveTextsByDigest(
  executor: Executor,
  scopeId: string,
  digests: readonly string[],
): Promise<Map<string, string>> {
  if (digests.length === 0) {
    return new Map();
  }
  const { rows } = await drizzleOf(executor).execute<{
    digest: string;
    id: string;
  }>(sql`
    select distinct on (digest) digest, id from stored_text
    where scope_id = ${scopeId} and erased_at is null and digest = any(${textArray(digests)})
    order by digest, created_at, id`);
  return new Map(rows.map((row) => [row.digest, row.id]));
}

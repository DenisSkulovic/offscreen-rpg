import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** Advisory-lock class of the per-story content scope lock (shared by writers, exclusive for erasure). */
export const CONTENT_SCOPE_LOCK_CLASS = 0x53504332;

/** The shared content scope lock; root before member, as every root holder does. */
export async function lockContentScopeShared(
  tx: Tx,
  storyId: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock_shared(${CONTENT_SCOPE_LOCK_CLASS}::int4, hashtext(${storyId}::text))`,
  );
}

/** The two-int key of the scope lock, for the exclusive (erasure) side. */
export const scopeKey = (storyId: string) =>
  sql`${CONTENT_SCOPE_LOCK_CLASS}::int4, hashtext(${storyId}::text)`;

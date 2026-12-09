import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { hasCurrentGrant, isAdoptableRoot } from './eligibility.js';
import { collectionEdition, collectionIndexedEdition } from '../db/tables.js';
import {
  NOT_AVAILABLE,
  lockRoot,
  readGrantRole,
  type Actor,
  type NotAvailable,
} from '../operations.js';
import { ensureIndexed } from '../search/indexed-text.js';
import {
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
} from '../search/search.js';

/** The exact immutable source a consumer may persist (scoped FK to `collection_edition`). */
export interface AdoptableEdition {
  readonly collectionId: string;
  readonly edition: number;
}

/**
 * Frozen adoption admission, called inside the consuming owner's transaction. Locks the
 * source root (so retirement or revocation either precedes this check or follows the
 * consumer's commit), then checks that the source is an active ordinary collection, the
 * actor currently has named access, and the exact edition exists. Never upgrades to the
 * latest edition. Records the pin and indexes it: an edition whose not-yet-indexed text fits
 * the working bound (64 MiB, 500 bodies) is pinned `eager` and indexed here, under the root
 * lock; a larger one is pinned `on-demand` and nothing is indexed (OD-W10-1). Codec and
 * statement errors are thrown so the caller's transaction rolls back. The consumer persists the pin itself; adopted
 * reads afterwards never consult this collection's grants.
 */
export async function requireAdoptableEdition(
  tx: Tx,
  actor: Actor,
  pin: AdoptableEdition,
): Promise<
  { readonly kind: 'ok'; readonly pin: AdoptableEdition } | NotAvailable
> {
  const root = await lockRoot(tx, pin.collectionId);
  if (!isAdoptableRoot(root)) {
    return NOT_AVAILABLE;
  }
  if (
    !hasCurrentGrant(await readGrantRole(tx, pin.collectionId, actor.userId))
  ) {
    return NOT_AVAILABLE;
  }
  const [edition] = await tx
    .select({ edition: collectionEdition.edition })
    .from(collectionEdition)
    .where(
      and(
        eq(collectionEdition.collectionId, pin.collectionId),
        eq(collectionEdition.edition, pin.edition),
      ),
    );
  if (edition === undefined) {
    return NOT_AVAILABLE;
  }
  await pinEdition(tx, pin);
  return {
    kind: 'ok',
    pin: { collectionId: pin.collectionId, edition: pin.edition },
  };
}

/**
 * Records the pin; indexes the edition's missing texts when they fit the working bound.
 * Requires READ COMMITTED: the "not yet indexed" read must see edits committed before the
 * root lock was granted. A REPEATABLE READ snapshot could predate a concurrent prune and pin
 * `eager` without indexing, and an `eager` pin is never rewritten.
 */
async function pinEdition(tx: Tx, pin: AdoptableEdition): Promise<void> {
  const { rows: level } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  if (level[0]?.level !== 'read committed') {
    throw new Error(
      `requireAdoptableEdition requires a READ COMMITTED transaction, found ${level[0]?.level ?? 'unknown'}`,
    );
  }
  const { rows } = await tx.execute<{
    digest: string;
    byte_length: number;
  }>(sql`
    select distinct c.digest, c.byte_length
    from collection_document_version v
    join collection_content c
      on c.collection_id = v.collection_id and c.digest = v.body_sha256
    where v.collection_id = ${pin.collectionId}
      and v.from_edition <= ${pin.edition}
      and (v.to_edition is null or v.to_edition > ${pin.edition})
      and not exists (
        select 1 from collection_search_text t
        where t.collection_id = c.collection_id and t.digest = c.digest)`);
  const bytes = rows.reduce((sum, row) => sum + Number(row.byte_length), 0);
  const eager =
    bytes <= MAX_WORKING_TOTAL_BYTES && rows.length <= MAX_WORKING_BODIES;
  const inserted = await tx
    .insert(collectionIndexedEdition)
    .values({
      collectionId: pin.collectionId,
      edition: pin.edition,
      mode: eager ? 'eager' : 'on-demand',
    })
    .onConflictDoNothing()
    .returning({ edition: collectionIndexedEdition.edition });
  if (eager && inserted.length > 0) {
    await ensureIndexed(
      tx,
      pin.collectionId,
      new Map(rows.map((row) => [row.digest, undefined])),
    );
  }
}

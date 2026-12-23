import { and, desc, eq, sql } from 'drizzle-orm';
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
import { searchIndex } from '../document-collections.module.js';
import {
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
} from '../search/ranking-bounds.rules.js';

/** The exact immutable source a consumer may persist (scoped FK to `collection_edition`). */
export interface AdoptableEdition {
  readonly collectionId: string;
  readonly edition: number;
}

/** What an admission returns: the pin to persist and that edition's title. */
export interface Adopted {
  readonly kind: 'ok';
  readonly pin: AdoptableEdition;
  readonly title: string;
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
export function requireAdoptableEdition(
  tx: Tx,
  actor: Actor,
  pin: AdoptableEdition,
): Promise<Adopted | NotAvailable> {
  return admit(tx, actor, pin.collectionId, pin.edition);
}

/**
 * Adoption admission of the collection's current edition: the same admission as
 * `requireAdoptableEdition`, with the edition read under the source root lock, so the pin
 * returned is the edition current when the lock was granted (DC-101).
 */
export function adoptCurrentEdition(
  tx: Tx,
  actor: Actor,
  collectionId: string,
): Promise<Adopted | NotAvailable> {
  return admit(tx, actor, collectionId, 'current');
}

async function admit(
  tx: Tx,
  actor: Actor,
  collectionId: string,
  wanted: number | 'current',
): Promise<Adopted | NotAvailable> {
  const root = await lockRoot(tx, collectionId);
  if (!isAdoptableRoot(root)) {
    return NOT_AVAILABLE;
  }
  if (!hasCurrentGrant(await readGrantRole(tx, collectionId, actor.userId))) {
    return NOT_AVAILABLE;
  }
  const [edition] = await tx
    .select({
      edition: collectionEdition.edition,
      title: collectionEdition.title,
    })
    .from(collectionEdition)
    .where(
      wanted === 'current'
        ? eq(collectionEdition.collectionId, collectionId)
        : and(
            eq(collectionEdition.collectionId, collectionId),
            eq(collectionEdition.edition, wanted),
          ),
    )
    .orderBy(desc(collectionEdition.edition))
    .limit(1);
  if (edition === undefined) {
    return NOT_AVAILABLE;
  }
  const pin = { collectionId, edition: edition.edition };
  await pinEdition(tx, pin);
  return { kind: 'ok', pin, title: edition.title };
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
    text_id: string;
    byte_length: number;
  }>(sql`
    select distinct c.id as text_id, c.byte_length
    from collection_document_version v
    join stored_text c
      on c.scope_id = v.collection_id and c.id = v.body_text_id
    where v.collection_id = ${pin.collectionId}
      and v.from_edition <= ${pin.edition}
      and (v.to_edition is null or v.to_edition > ${pin.edition})
      and not exists (
        select 1 from collection_search_text t
        where t.collection_id = c.scope_id and t.text_id = c.id)`);
  const bytes = rows.reduce((sum, row) => sum + row.byte_length, 0);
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
    await searchIndex.ensureIndexed(
      tx,
      pin.collectionId,
      new Map(rows.map((row) => [row.text_id, undefined])),
    );
  }
}

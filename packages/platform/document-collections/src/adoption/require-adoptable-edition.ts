import { and, eq } from 'drizzle-orm';
import { collectionEdition } from '../db/tables.js';
import {
  NOT_AVAILABLE,
  lockRoot,
  readGrantRole,
  type Actor,
  type NotAvailable,
  type Tx,
} from '../operations.js';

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
 * latest edition and does no object work. The consumer persists the pin itself; adopted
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
  if (root === undefined || root.mode !== 'ordinary' || root.retiredAt !== null)
    return NOT_AVAILABLE;
  if ((await readGrantRole(tx, pin.collectionId, actor.userId)) === undefined)
    return NOT_AVAILABLE;
  const [edition] = await tx
    .select({ edition: collectionEdition.edition })
    .from(collectionEdition)
    .where(
      and(
        eq(collectionEdition.collectionId, pin.collectionId),
        eq(collectionEdition.edition, pin.edition),
      ),
    );
  if (edition === undefined) return NOT_AVAILABLE;
  return {
    kind: 'ok',
    pin: { collectionId: pin.collectionId, edition: pin.edition },
  };
}

import { eq, sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { documentCollection } from '../db/tables.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import type { Actor } from '../operations/operation.types.js';
import { runOwnerWrite, type OwnerWriteResult } from './owner-write.js';
import {
  invalidInput,
  lifecycleSchema,
  type InvalidInput,
} from './validation.js';

export type RetireResult =
  OwnerWriteResult<'collection-retired' | 'unchanged'> | InvalidInput;
export type RestoreResult =
  OwnerWriteResult<'collection-restored' | 'unchanged'> | InvalidInput;

/**
 * Retires an active ordinary collection (DC-8): reversible, nothing is deleted, and its
 * editions, members and visibility are kept. While retired only its Owners read it (DC-9).
 */
export function retireCollection(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<RetireResult> {
  return setRetired(db, actor, input, 'collection-retired');
}

/** Restores a retired ordinary collection with its editions, members and visibility (DC-8). */
export function restoreCollection(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<RestoreResult> {
  return setRetired(db, actor, input, 'collection-restored');
}

async function setRetired<
  D extends 'collection-retired' | 'collection-restored',
>(
  db: Db,
  actor: Actor,
  input: unknown,
  done: D,
): Promise<OwnerWriteResult<D | 'unchanged'> | InvalidInput> {
  const parsed = lifecycleSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error);
  }
  const { collectionId, operationId } = parsed.data;
  const retire = done === 'collection-retired';
  const action = retire ? 'retire-collection' : 'restore-collection';
  const digest = canonicalDigest(action, actor, { collectionId });
  return db.transaction((tx) =>
    runOwnerWrite<D | 'unchanged', never>(
      tx,
      actor,
      { action, collectionId, operationId, digest, kinds: [done, 'unchanged'] },
      async (root) => {
        if ((root.retiredAt !== null) === retire) {
          return 'unchanged';
        }
        await tx
          .update(documentCollection)
          .set({ retiredAt: retire ? sql`now()` : null })
          .where(eq(documentCollection.id, collectionId));
        return done;
      },
    ),
  );
}

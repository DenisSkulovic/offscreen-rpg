import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/tables.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import {
  OPERATION_CONFLICT,
  type Actor,
  type OperationConflict,
} from '../operations/operation.types.js';
import {
  createCollectionSchema,
  invalidInput,
  type InvalidInput,
} from './validation.js';

type CreateCollectionResult =
  | {
      readonly kind: 'created';
      readonly collectionId: string;
      readonly replayed: boolean;
    }
  | OperationConflict
  | InvalidInput;

/**
 * Creates an ordinary collection: the root, genesis edition 0 and the creator's
 * first owner grant commit together. The root carries the creation receipt
 * (creator + operation id + digest), so a retry resolves to the same collection.
 */
export async function createCollection(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<CreateCollectionResult> {
  const parsed = createCollectionSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error);
  }
  const { operationId, title } = parsed.data;
  const digest = canonicalDigest('create-collection', actor, { title });
  const collectionId = randomUUID();

  return db.transaction(async (tx) => {
    // 1. Claim the creation namespace; a concurrent identical creation waits on the
    //    unique key and then falls through to the replay branch.
    const inserted = await tx
      .insert(documentCollection)
      .values({
        id: collectionId,
        creatorUserId: actor.userId,
        creationOperationId: operationId,
        creationDigest: digest,
        mode: 'ordinary',
      })
      .onConflictDoNothing()
      .returning({ id: documentCollection.id });

    // 2. Replay: the same operation returns the stored result, a different digest conflicts.
    if (inserted.length === 0) {
      const [existing] = await tx
        .select({
          id: documentCollection.id,
          digest: documentCollection.creationDigest,
        })
        .from(documentCollection)
        .where(
          and(
            eq(documentCollection.creatorUserId, actor.userId),
            eq(documentCollection.creationOperationId, operationId),
          ),
        );
      if (existing === undefined) {
        throw new Error('Creation conflict without a stored root');
      }
      if (existing.digest !== digest) {
        return OPERATION_CONFLICT;
      }
      return {
        kind: 'created',
        collectionId: existing.id,
        replayed: true,
      } as const;
    }

    // 3. Genesis edition and first owner, in the same transaction.
    await tx
      .insert(collectionEdition)
      .values({ collectionId, edition: 0, title });
    await tx
      .insert(collectionGrant)
      .values({ collectionId, userId: actor.userId, role: 'owner' });
    return { kind: 'created', collectionId, replayed: false } as const;
  });
}

import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import { titleSchema } from '../collections/validation.js';
import { collectionEdition, documentCollection } from '../db/tables.js';
import { editionCommits } from '../document-collections.module.js';
import { prepareBatch } from '../documents/batch.rules.js';
import type { PreparedBatch } from '../documents/changes.types.js';
import type { EditResult } from '../documents/edit.types.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type NotAvailable,
  type OperationConflict,
} from '../operations/operation.types.js';

/**
 * Trusted manager context, built by the consuming owner after it has verified its own
 * persisted association, actor/task/purpose and live fence. Never browser- or
 * model-supplied; this package performs no game-membership check.
 */
export interface ManagerContext {
  readonly scopeId: string;
  /** Audit identity recorded on the root and receipts; never an authority. */
  readonly actorId: string;
}

const managerSchema = z.strictObject({
  scopeId: z.string().min(1).max(256),
  actorId: z.string().min(1).max(256),
});
const createSchema = z.strictObject({
  operationId: z.uuid(),
  title: titleSchema,
});

export type CreateManagedResult =
  | {
      readonly kind: 'created';
      readonly collectionId: string;
      readonly replayed: boolean;
    }
  | OperationConflict
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] };

/**
 * Creates a managed root with genesis edition 0 and no grants, inside the caller's
 * transaction (SQL only, no half-linked exposure). The manager scope is immutable.
 */
export async function createManagedCollection(
  tx: Tx,
  manager: ManagerContext,
  input: unknown,
): Promise<CreateManagedResult> {
  const trusted = managerSchema.safeParse(manager);
  const parsed = createSchema.safeParse(input);
  if (!trusted.success || !parsed.success) {
    const issues = [
      ...(trusted.error?.issues ?? []),
      ...(parsed.error?.issues ?? []),
    ];
    return {
      kind: 'invalid-input',
      issues: issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    };
  }
  const { operationId, title } = parsed.data;
  const digest = canonicalDigest(
    'create-collection',
    { userId: manager.actorId },
    {
      scopeId: manager.scopeId,
      title,
    },
  );
  const collectionId = randomUUID();

  // 1. Claim the creation namespace; a replay falls through to the stored root.
  const inserted = await tx
    .insert(documentCollection)
    .values({
      id: collectionId,
      creatorUserId: manager.actorId,
      creationOperationId: operationId,
      creationDigest: digest,
      mode: 'managed',
      managerScopeId: manager.scopeId,
    })
    .onConflictDoNothing()
    .returning({ id: documentCollection.id });

  if (inserted.length === 0) {
    const [existing] = await tx
      .select({
        id: documentCollection.id,
        digest: documentCollection.creationDigest,
      })
      .from(documentCollection)
      .where(
        and(
          eq(documentCollection.creatorUserId, manager.actorId),
          eq(documentCollection.creationOperationId, operationId),
        ),
      );
    if (existing === undefined) {
      throw new Error('Creation conflict without a stored root');
    }
    if (existing.digest !== digest) {
      return OPERATION_CONFLICT;
    }
    return { kind: 'created', collectionId: existing.id, replayed: true };
  }

  // 2. Genesis only; managed roots have no ordinary grants.
  await tx
    .insert(collectionEdition)
    .values({ collectionId, edition: 0, title });
  return { kind: 'created', collectionId, replayed: false };
}

/** A validated, hashed candidate; holds exact bodies and hashes for one exact base. */
export interface PreparedManagedEdition {
  readonly scopeId: string;
  readonly actorId: string;
  readonly baseEdition: number;
  readonly digest: string;
  readonly batch: PreparedBatch;
}

export type PrepareManagedResult =
  | { readonly kind: 'ok'; readonly prepared: PreparedManagedEdition }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] };

/**
 * Validates outside SQL: shape, paths, bounds, body size and hashes. The exact base is
 * mandatory; there is no latest fallback. An empty change list is an intentional empty
 * checkpoint. Pure; no database access.
 */
export function prepareManagedEdition(
  manager: ManagerContext,
  input: unknown,
): PrepareManagedResult {
  const trusted = managerSchema.safeParse(manager);
  if (!trusted.success) {
    return {
      kind: 'invalid-input',
      issues: trusted.error.issues.map(
        (i) => `manager.${i.path.join('.')}: ${i.message}`,
      ),
    };
  }
  const base = z
    .object({ baseEdition: z.number().int().min(0) })
    .loose()
    .safeParse(input);
  if (!base.success) {
    return {
      kind: 'invalid-input',
      issues: ['baseEdition: an exact base edition is required'],
    };
  }
  const result = prepareBatch(input, { allowEmpty: true });
  if (result.kind === 'invalid-input') {
    return result;
  }
  const baseEdition = base.data.baseEdition;
  const digest = canonicalDigest(
    'publish-managed-edition',
    { userId: manager.actorId },
    {
      scopeId: manager.scopeId,
      batch: result.batch.digestInput,
    },
  );
  return {
    kind: 'ok',
    prepared: {
      scopeId: manager.scopeId,
      actorId: manager.actorId,
      baseEdition,
      digest,
      batch: result.batch,
    },
  };
}

/**
 * Applies a prepared edition inside the caller's single transaction (with the scene and
 * progression). Locks the managed root, checks the exact base and the scope, writes the
 * receipt and edition as in an ordinary edit. A stale base is refused. Lock order: the
 * consumer holds its own earlier-rank locks first; this takes only the collection root.
 */
export async function commitManagedEdition(
  tx: Tx,
  manager: ManagerContext,
  prepared: PreparedManagedEdition,
): Promise<EditResult> {
  if (
    manager.scopeId !== prepared.scopeId ||
    manager.actorId !== prepared.actorId
  ) {
    return OPERATION_CONFLICT;
  }
  return editionCommits.commit(
    tx,
    { userId: manager.actorId },
    {
      batch: prepared.batch,
      digest: prepared.digest,
      access: { kind: 'managed', scopeId: manager.scopeId },
    },
  );
}

/**
 * A trusted consumer's read of a managed collection's current edition, in its own
 * transaction (DC-98). Only the holder of the collection's manager scope is answered; an
 * ordinary, missing or foreign-scope collection is `not-available`.
 */
export async function getManagedEdition(
  tx: Tx,
  manager: ManagerContext,
  collectionId: string,
): Promise<
  | {
      readonly kind: 'ok';
      readonly edition: number;
      readonly title: string;
      readonly createdAt: string;
    }
  | NotAvailable
> {
  const [root] = await tx
    .select({
      mode: documentCollection.mode,
      managerScopeId: documentCollection.managerScopeId,
    })
    .from(documentCollection)
    .where(eq(documentCollection.id, collectionId));
  if (root?.mode !== 'managed' || root.managerScopeId !== manager.scopeId) {
    return NOT_AVAILABLE;
  }
  const [row] = await tx
    .select({
      edition: collectionEdition.edition,
      title: collectionEdition.title,
      createdAt: collectionEdition.createdAt,
    })
    .from(collectionEdition)
    .where(eq(collectionEdition.collectionId, collectionId))
    .orderBy(desc(collectionEdition.edition))
    .limit(1);
  return row === undefined ? NOT_AVAILABLE : { kind: 'ok', ...row };
}

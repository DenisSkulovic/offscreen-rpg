import { and, count, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { collectionGrant } from '../db/tables.js';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  RETIRED,
  canonicalDigest,
  findReceipt,
  insertReceipt,
  lockRoot,
  readGrantRole,
  type Actor,
  type Forbidden,
  type GrantRole,
  type NotAvailable,
  type OperationAction,
  type OperationConflict,
  type OperationResultKind,
  type Retired,
} from '../operations.js';
import {
  invalidInput,
  revokeGrantSchema,
  setGrantRoleSchema,
  type InvalidInput,
} from './validation.js';

export type GrantResult =
  | {
      readonly kind:
        | 'grant-added'
        | 'grant-role-changed'
        | 'grant-unchanged'
        | 'grant-revoked';
      readonly replayed: boolean;
    }
  | { readonly kind: 'last-owner' }
  | NotAvailable
  | Forbidden
  | Retired
  | OperationConflict
  | InvalidInput;

const GRANT_KINDS: readonly OperationResultKind[] = [
  'grant-added',
  'grant-role-changed',
  'grant-unchanged',
  'grant-revoked',
];

/** Gives `userId` the role, adding or changing the current membership. Owner only. */
export async function setGrantRole(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<GrantResult> {
  const parsed = setGrantRoleSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error);
  }
  const { collectionId, operationId, userId, role } = parsed.data;
  const digest = canonicalDigest('set-grant-role', actor, {
    collectionId,
    userId,
    role,
  });

  return db.transaction((tx) =>
    runGrantWrite(
      tx,
      actor,
      'set-grant-role',
      { collectionId, operationId, digest },
      async () => {
        const target = await readGrantRole(tx, collectionId, userId);
        if (target === role) {
          return { kind: 'grant-unchanged' } as const;
        }
        if (target === undefined) {
          await tx
            .insert(collectionGrant)
            .values({ collectionId, userId, role });
          return { kind: 'grant-added' } as const;
        }
        if (target === 'owner' && (await ownerCount(tx, collectionId)) < 2) {
          return { kind: 'last-owner' } as const;
        }
        await tx
          .update(collectionGrant)
          .set({ role })
          .where(
            and(
              eq(collectionGrant.collectionId, collectionId),
              eq(collectionGrant.userId, userId),
            ),
          );
        return { kind: 'grant-role-changed' } as const;
      },
    ),
  );
}

/** Removes the current membership of `userId`. Owner only; never the last owner. */
export async function revokeGrant(
  db: Db,
  actor: Actor,
  input: unknown,
): Promise<GrantResult> {
  const parsed = revokeGrantSchema.safeParse(input);
  if (!parsed.success) {
    return invalidInput(parsed.error);
  }
  const { collectionId, operationId, userId } = parsed.data;
  const digest = canonicalDigest('revoke-grant', actor, {
    collectionId,
    userId,
  });

  return db.transaction((tx) =>
    runGrantWrite(
      tx,
      actor,
      'revoke-grant',
      { collectionId, operationId, digest },
      async () => {
        const target = await readGrantRole(tx, collectionId, userId);
        if (target === undefined) {
          return { kind: 'grant-unchanged' } as const;
        }
        if (target === 'owner' && (await ownerCount(tx, collectionId)) < 2) {
          return { kind: 'last-owner' } as const;
        }
        await tx
          .delete(collectionGrant)
          .where(
            and(
              eq(collectionGrant.collectionId, collectionId),
              eq(collectionGrant.userId, userId),
            ),
          );
        return { kind: 'grant-revoked' } as const;
      },
    ),
  );
}

type Change =
  | {
      kind:
        | 'grant-added'
        | 'grant-role-changed'
        | 'grant-unchanged'
        | 'grant-revoked';
    }
  | { kind: 'last-owner' };

/**
 * Shared grant-writer skeleton. Order: root lock, actor membership, replay by
 * receipt (so a retry after the actor's own demotion still resolves), actor is
 * owner, the change with its last-owner rule, then the receipt. Ownership is
 * counted under the root lock, so concurrent demotions cannot remove the last owner.
 */
async function runGrantWrite(
  tx: Tx,
  actor: Actor,
  action: OperationAction,
  command: { collectionId: string; operationId: string; digest: string },
  change: () => Promise<Change>,
): Promise<GrantResult> {
  const { collectionId, operationId, digest } = command;

  // 1. Serialize all membership writers on the root; hide absence and non-membership alike.
  const root = await lockRoot(tx, collectionId);
  if (root === undefined || root.mode !== 'ordinary') {
    return NOT_AVAILABLE;
  }
  const actorRole = await readGrantRole(tx, collectionId, actor.userId);
  if (actorRole === undefined) {
    return NOT_AVAILABLE;
  }

  // 2. Replay: same digest returns the stored result, otherwise a conflict.
  const receipt = await findReceipt(tx, collectionId, operationId);
  if (receipt !== undefined) {
    if (
      receipt.digest !== digest ||
      !GRANT_KINDS.includes(receipt.resultKind)
    ) {
      return OPERATION_CONFLICT;
    }
    return { kind: receipt.resultKind as 'grant-added', replayed: true };
  }

  // 3. Only a current owner of an active collection changes membership.
  if (actorRole !== 'owner') {
    return FORBIDDEN;
  }
  if (root.retiredAt !== null) {
    return RETIRED;
  }

  // 4. Apply the change (last-owner rule inside), then record the receipt.
  const outcome = await change();
  if (outcome.kind === 'last-owner') {
    return outcome;
  }
  await insertReceipt(tx, {
    collectionId,
    operationId,
    actor,
    action,
    digest,
    resultKind: outcome.kind,
  });
  return { kind: outcome.kind, replayed: false };
}

async function ownerCount(tx: Tx, collectionId: string): Promise<number> {
  const [row] = await tx
    .select({ owners: count() })
    .from(collectionGrant)
    .where(
      and(
        eq(collectionGrant.collectionId, collectionId),
        eq(collectionGrant.role, 'owner' satisfies GrantRole),
      ),
    );
  return row?.owners ?? 0;
}

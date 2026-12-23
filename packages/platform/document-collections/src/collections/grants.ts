import { and, count, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { collectionGrant } from '../db/tables.js';
import { locks } from '../document-collections.module.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import {
  RETIRED,
  type Actor,
  type GrantRole,
  type Retired,
} from '../operations/operation.types.js';
import { runOwnerWrite, type OwnerWriteResult } from './owner-write.js';
import {
  invalidInput,
  revokeGrantSchema,
  setGrantRoleSchema,
  type InvalidInput,
} from './validation.js';

type GrantKind =
  'grant-added' | 'grant-role-changed' | 'grant-unchanged' | 'grant-revoked';

type GrantResult =
  | OwnerWriteResult<GrantKind>
  | { readonly kind: 'last-owner' }
  | Retired
  | InvalidInput;

const LAST_OWNER = { kind: 'last-owner' } as const;

const GRANT_KINDS: readonly GrantKind[] = [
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
    runOwnerWrite<GrantKind, Retired | typeof LAST_OWNER>(
      tx,
      actor,
      {
        action: 'set-grant-role',
        collectionId,
        operationId,
        digest,
        kinds: GRANT_KINDS,
      },
      async (root) => {
        // Membership of a retired collection is frozen until it is restored (DC-9).
        if (root.retiredAt !== null) {
          return RETIRED;
        }
        const target = await locks.readGrantRole(tx, collectionId, userId);
        if (target === role) {
          return 'grant-unchanged';
        }
        if (target === undefined) {
          await tx
            .insert(collectionGrant)
            .values({ collectionId, userId, role });
          return 'grant-added';
        }
        if (target === 'owner' && (await ownerCount(tx, collectionId)) < 2) {
          return LAST_OWNER;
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
        return 'grant-role-changed';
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
    runOwnerWrite<GrantKind, Retired | typeof LAST_OWNER>(
      tx,
      actor,
      {
        action: 'revoke-grant',
        collectionId,
        operationId,
        digest,
        kinds: GRANT_KINDS,
      },
      async (root) => {
        // Membership of a retired collection is frozen until it is restored (DC-9).
        if (root.retiredAt !== null) {
          return RETIRED;
        }
        const target = await locks.readGrantRole(tx, collectionId, userId);
        if (target === undefined) {
          return 'grant-unchanged';
        }
        if (target === 'owner' && (await ownerCount(tx, collectionId)) < 2) {
          return LAST_OWNER;
        }
        await tx
          .delete(collectionGrant)
          .where(
            and(
              eq(collectionGrant.collectionId, collectionId),
              eq(collectionGrant.userId, userId),
            ),
          );
        return 'grant-revoked';
      },
    ),
  );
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

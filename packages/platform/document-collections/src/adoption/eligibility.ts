import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import { collectionGrant, documentCollection } from '../db/tables.js';
import type { GrantRole, LockedRoot } from '../operations.js';

/** Ordinary, active root: the same shape `lockRoot` supplies before grant and edition checks. */
export function isAdoptableRoot(
  root: LockedRoot | undefined,
): root is LockedRoot {
  return (
    root !== undefined && root.mode === 'ordinary' && root.retiredAt === null
  );
}

/** A current named grant, any role; matches adoption admission before edition verification. */
export function hasCurrentGrant(
  role: GrantRole | undefined,
): role is GrantRole {
  return role !== undefined;
}

/** SQL fragment on `document_collection` shared by the catalogue and adoption admission. */
export function adoptableRootWhere(): SQL {
  return and(
    eq(documentCollection.mode, 'ordinary'),
    isNull(documentCollection.retiredAt),
  )!;
}

export type CatalogueScope = 'mine' | 'shared';

/** Grant role filter for catalogue slices (current grant only; the join supplies the actor). */
export function catalogueScopeGrantWhere(scope: CatalogueScope): SQL {
  return scope === 'mine'
    ? eq(collectionGrant.role, 'owner')
    : or(
        eq(collectionGrant.role, 'editor'),
        eq(collectionGrant.role, 'reader'),
      )!;
}

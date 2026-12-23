import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import { collectionGrant, documentCollection } from '../../db/index.js';

/** SQL fragment on `document_collection` shared by the catalogue and adoption admission. */
export function adoptableRootWhere(): SQL | undefined {
  return and(
    eq(documentCollection.mode, 'ordinary'),
    isNull(documentCollection.retiredAt),
  );
}

export type CatalogueScope = 'mine' | 'shared';

/** Grant role filter for catalogue slices (current grant only; the join supplies the actor). */
export function catalogueScopeGrantWhere(
  scope: CatalogueScope,
): SQL | undefined {
  return scope === 'mine'
    ? eq(collectionGrant.role, 'owner')
    : or(
        eq(collectionGrant.role, 'editor'),
        eq(collectionGrant.role, 'reader'),
      );
}

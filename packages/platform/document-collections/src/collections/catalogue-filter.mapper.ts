import { and, eq, isNull, or } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { collectionGrant, documentCollection } from '../db/index.js';
import type { CatalogueScope } from './catalogue.types.js';

/** The active ordinary roots, as a SQL condition on `document_collection`. */
export function adoptableRootWhere(): SQL | undefined {
  return and(
    eq(documentCollection.mode, 'ordinary'),
    isNull(documentCollection.retiredAt),
  );
}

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

import { and, asc, eq, gt, max, or, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
  type CatalogueScope,
} from '../adoption/eligibility-filter.mapper.js';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/index.js';
import { likeContains } from '../search/query.rules.js';
import type { CursorKey } from './catalogue.types.js';

export interface CatalogueQuery {
  readonly userId: string;
  readonly scope: CatalogueScope;
  readonly name: string;
  readonly after: CursorKey | undefined;
  readonly take: number;
}

/** The adoptable collections of one member, at their current editions. */
export class CatalogueRepository {
  listAdoptable(
    executor: Executor,
    { userId, scope, name, after, take }: CatalogueQuery,
  ) {
    const head = executor
      .select({
        collectionId: collectionEdition.collectionId,
        edition: max(collectionEdition.edition).as('head_edition'),
      })
      .from(collectionEdition)
      .groupBy(collectionEdition.collectionId)
      .as('head');

    return executor
      .select({
        collectionId: documentCollection.id,
        edition: collectionEdition.edition,
        title: collectionEdition.title,
      })
      .from(collectionGrant)
      .innerJoin(
        documentCollection,
        eq(collectionGrant.collectionId, documentCollection.id),
      )
      .innerJoin(head, eq(head.collectionId, documentCollection.id))
      .innerJoin(
        collectionEdition,
        and(
          eq(collectionEdition.collectionId, head.collectionId),
          eq(collectionEdition.edition, head.edition),
        ),
      )
      .where(
        and(
          eq(collectionGrant.userId, userId),
          adoptableRootWhere(),
          catalogueScopeGrantWhere(scope),
          name === ''
            ? undefined
            : sql`${collectionEdition.title} like ${likeContains(name)} escape '\\'`,
          after === undefined ? undefined : keysetAfter(after),
        ),
      )
      .orderBy(asc(collectionEdition.title), asc(documentCollection.id))
      .limit(take);
  }
}

function keysetAfter(key: CursorKey) {
  return or(
    gt(collectionEdition.title, key.title),
    and(
      eq(collectionEdition.title, key.title),
      gt(documentCollection.id, key.collectionId),
    ),
  );
}

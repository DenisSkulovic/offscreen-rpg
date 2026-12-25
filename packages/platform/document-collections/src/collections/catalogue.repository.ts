import { and, asc, eq, gt, max, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/index.js';
import { likeContains } from '../operations/like-pattern.rules.js';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
} from './catalogue-filter.mapper.js';
import type {
  CatalogueScope,
  CursorKey,
  ListCollectionItem,
} from './catalogue.types.js';

export interface CatalogueQuery {
  readonly userId: string;
  readonly scope: CatalogueScope;
  readonly name: string;
  readonly after: CursorKey | undefined;
  readonly take: number;
}

/** The catalogue query: the adoptable collections of one member at their current edition. */
export class CatalogueRepository {
  async listAdoptable(
    executor: Executor,
    { userId, scope, name, after, take }: CatalogueQuery,
  ): Promise<ListCollectionItem[]> {
    const head = executor
      .select({
        collectionId: collectionEdition.collectionId,
        edition: max(collectionEdition.edition).as('head_edition'),
      })
      .from(collectionEdition)
      .groupBy(collectionEdition.collectionId)
      .as('head');

    return await executor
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
            : sql`${collectionEdition.title} LIKE ${likeContains(name)} ESCAPE '\\'`,
          after === undefined ? undefined : this.keysetAfter(after),
        ),
      )
      .orderBy(asc(collectionEdition.title), asc(documentCollection.id))
      .limit(take);
  }

  private keysetAfter(key: CursorKey): SQL | undefined {
    return or(
      gt(collectionEdition.title, key.title),
      and(
        eq(collectionEdition.title, key.title),
        gt(documentCollection.id, key.collectionId),
      ),
    );
  }
}

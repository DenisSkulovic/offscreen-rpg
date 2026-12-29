import { and, asc, desc, eq, gt, or, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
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
    const head = this.adoptableHead(executor);

    // The order is by the newest title, which no index of the member's grants holds. So a page
    // reads and sorts all the collections of the one who asks: it grows with those, not with others'.
    return await executor
      .select({
        collectionId: collectionGrant.collectionId,
        edition: head.edition,
        title: head.title,
      })
      .from(collectionGrant)
      .innerJoinLateral(head, sql`true`)
      .where(
        and(
          eq(collectionGrant.userId, userId),
          catalogueScopeGrantWhere(scope),
          name === ''
            ? undefined
            : sql`${head.title} LIKE ${likeContains(name)} ESCAPE '\\'`,
          after === undefined ? undefined : this.keysetAfter(head.title, after),
        ),
      )
      .orderBy(asc(head.title), asc(collectionGrant.collectionId))
      .limit(take);
  }

  /**
   * The newest edition of the collection that a grant names, if that collection can be adopted. It
   * ends in a limit, so PostgreSQL looks it up for each grant: joined beside the grants, the
   * collections of everybody are read whole for a member who has many.
   */
  private adoptableHead(executor: Executor) {
    return executor
      .select({
        edition: collectionEdition.edition,
        title: collectionEdition.title,
      })
      .from(collectionEdition)
      .innerJoin(
        documentCollection,
        eq(documentCollection.id, collectionEdition.collectionId),
      )
      .where(
        and(
          eq(collectionEdition.collectionId, collectionGrant.collectionId),
          adoptableRootWhere(),
        ),
      )
      .orderBy(desc(collectionEdition.edition))
      .limit(1)
      .as('head');
  }

  private keysetAfter(title: AnyColumn, key: CursorKey): SQL | undefined {
    return or(
      gt(title, key.title),
      and(
        eq(title, key.title),
        gt(collectionGrant.collectionId, key.collectionId),
      ),
    );
  }
}

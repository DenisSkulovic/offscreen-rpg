import { and, asc, count, eq, gt, max, or, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
  type CatalogueScope,
} from './adoption/eligibility-filter.mapper.js';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/index.js';
import type { GrantRole } from '../operations/operation.types.js';
import { likeContains } from '../reading/search/query.rules.js';
import type { CursorKey } from './catalogue.types.js';
import type { NewRoot } from './collection.types.js';

export interface CatalogueQuery {
  readonly userId: string;
  readonly scope: CatalogueScope;
  readonly name: string;
  readonly after: CursorKey | undefined;
  readonly take: number;
}

/**
 * The collection roots and their genesis editions, the current memberships (changed under the
 * root lock) and the catalogue of one member's adoptable collections.
 */
export class CollectionRepository {
  /** False when the creator's operation id already has a root. */
  async insertRoot(tx: Tx, id: string, root: NewRoot): Promise<boolean> {
    const inserted = await tx
      .insert(documentCollection)
      .values({ id, ...root })
      .onConflictDoNothing()
      .returning({ id: documentCollection.id });
    return inserted.length > 0;
  }

  async findByCreation(
    tx: Tx,
    creatorUserId: string,
    operationId: string,
  ): Promise<{ id: string; digest: string } | undefined> {
    const [existing] = await tx
      .select({
        id: documentCollection.id,
        digest: documentCollection.creationDigest,
      })
      .from(documentCollection)
      .where(
        and(
          eq(documentCollection.creatorUserId, creatorUserId),
          eq(documentCollection.creationOperationId, operationId),
        ),
      );
    return existing;
  }

  async insertGenesisEdition(
    tx: Tx,
    collectionId: string,
    title: string,
  ): Promise<void> {
    await tx
      .insert(collectionEdition)
      .values({ collectionId, edition: 0, title });
  }

  async setRetired(
    tx: Tx,
    collectionId: string,
    retired: boolean,
  ): Promise<void> {
    await tx
      .update(documentCollection)
      .set({ retiredAt: retired ? sql`now()` : null })
      .where(eq(documentCollection.id, collectionId));
  }

  async insertGrant(
    tx: Tx,
    collectionId: string,
    userId: string,
    role: GrantRole,
  ): Promise<void> {
    await tx.insert(collectionGrant).values({ collectionId, userId, role });
  }

  async updateRole(
    tx: Tx,
    collectionId: string,
    userId: string,
    role: GrantRole,
  ): Promise<void> {
    await tx
      .update(collectionGrant)
      .set({ role })
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      );
  }

  async deleteGrant(
    tx: Tx,
    collectionId: string,
    userId: string,
  ): Promise<void> {
    await tx
      .delete(collectionGrant)
      .where(
        and(
          eq(collectionGrant.collectionId, collectionId),
          eq(collectionGrant.userId, userId),
        ),
      );
  }

  async countOwners(tx: Tx, collectionId: string): Promise<number> {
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
          after === undefined ? undefined : this.keysetAfter(after),
        ),
      )
      .orderBy(asc(collectionEdition.title), asc(documentCollection.id))
      .limit(take);
  }

  private keysetAfter(key: CursorKey) {
    return or(
      gt(collectionEdition.title, key.title),
      and(
        eq(collectionEdition.title, key.title),
        gt(documentCollection.id, key.collectionId),
      ),
    );
  }
}

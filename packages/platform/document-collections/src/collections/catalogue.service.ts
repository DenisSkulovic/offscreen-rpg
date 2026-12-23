import type { Db } from '@offscreen/db';
import { NOT_AVAILABLE, type Actor } from '../operations/operation.types.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import {
  bindListCursor,
  clampPageLimit,
  decodeListCursor,
  encodeListCursor,
  validateNameQuery,
} from './catalogue.rules.js';
import type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
} from './catalogue.types.js';

/**
 * Observational catalogue of adoptable collections at their current edition. Read-only: no
 * root lock, no edition pin and no adoption side effects.
 */
export class CollectionCatalogueService {
  constructor(
    private readonly db: Db,
    private readonly catalogue: CatalogueRepository,
  ) {}

  async list(
    actor: Actor,
    options: ListCollectionsOptions,
  ): Promise<ListCollectionsResult> {
    const { scope } = options;
    if (scope === 'public') {
      return NOT_AVAILABLE;
    }
    const validated = validateNameQuery(options.q);
    if (!validated.ok) {
      return validated.result;
    }
    const binding = bindListCursor(actor, scope, validated.q);
    const after =
      options.cursor === undefined
        ? undefined
        : decodeListCursor(options.cursor, binding);
    if (options.cursor !== undefined && after === undefined) {
      return { kind: 'invalid-cursor' };
    }
    const limit = clampPageLimit(options.limit);
    const rows = await this.catalogue.listAdoptable(this.db, {
      userId: actor.userId,
      scope,
      name: validated.q,
      after,
      take: limit + 1,
    });
    return this.toPage(rows, limit, binding);
  }

  private toPage(
    rows: readonly ListCollectionItem[],
    limit: number,
    binding: string,
  ): ListCollectionsResult {
    const items = rows.slice(0, limit).map((row) => ({
      collectionId: row.collectionId,
      edition: row.edition,
      title: row.title,
    }));
    const last = items[items.length - 1];
    return rows.length > limit && last !== undefined
      ? {
          kind: 'ok',
          items,
          nextCursor: encodeListCursor(binding, {
            title: last.title,
            collectionId: last.collectionId,
          }),
        }
      : { kind: 'ok', items };
  }
}

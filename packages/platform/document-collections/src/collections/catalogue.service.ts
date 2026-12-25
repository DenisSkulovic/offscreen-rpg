import type { Db } from '@offscreen/db';
import { NOT_AVAILABLE } from '../operations/operation.types.js';
import type { Actor } from '../operations/operation.types.js';
import { clampLimit } from '../versions/page.rules.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import {
  bindListCursor,
  decodeListCursor,
  encodeListCursor,
  validateNameQuery,
} from './catalogue.rules.js';
import type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
} from './catalogue.types.js';

/** The collections of one catalogue page when the caller names no limit. */
const CATALOGUE_PAGE = 50;

/** The catalogue of the collections that an actor can adopt now. */
export class CatalogueService {
  constructor(private readonly catalogue: CatalogueRepository) {}

  /** One page at each collection's current edition. It only reads: no lock and no pin. */
  async listCollections(
    db: Db,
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
      return { kind: 'invalid_cursor' };
    }
    const limit = clampLimit(options.limit, CATALOGUE_PAGE);
    const rows = await this.catalogue.listAdoptable(db, {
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

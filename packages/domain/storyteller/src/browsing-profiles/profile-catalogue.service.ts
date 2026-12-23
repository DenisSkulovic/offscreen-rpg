import type { Db } from '@offscreen/db';
import { toListItem, toSelectableItem } from './catalogue.mapper.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import type { ProfilePage, SelectableProfilePage } from './catalogue.types.js';
import {
  cataloguePage,
  readPageInput,
  type PageOptions,
} from './cursor.rules.js';

const invalidCursor = { status: 'invalid-cursor' } as const;

/** The paged profile lists, ordered by `(created_at, id)`. */
export class ProfileCatalogueService {
  constructor(
    private readonly db: Db,
    private readonly catalogue: Pick<
      CatalogueRepository,
      'listProfiles' | 'listSelectable'
    >,
  ) {}

  /**
   * `active` (default): built-ins, the actor's own and shared profiles and
   * public ones. `archived`: only archived custom profiles the actor owns.
   */
  async list(
    actorId: string,
    options: PageOptions & { status?: 'active' | 'archived' } = {},
  ): Promise<ProfilePage | typeof invalidCursor> {
    const input = readPageInput(options);
    if (!input) {
      return invalidCursor;
    }
    const rows = await this.catalogue.listProfiles(this.db, actorId, {
      ...input,
      status: options.status ?? 'active',
    });
    const page = cataloguePage(rows, input.limit);
    return {
      items: page.rows.map(toListItem),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    };
  }

  /**
   * Profiles a player may newly select, with exact head revision metadata (E2
   * §3.1 step 5). Advisory only: selection authorizes again when it is used.
   */
  async listSelectable(
    actorId: string,
    options: PageOptions = {},
  ): Promise<SelectableProfilePage | typeof invalidCursor> {
    const input = readPageInput(options);
    if (!input) {
      return invalidCursor;
    }
    const rows = await this.catalogue.listSelectable(this.db, actorId, input);
    const page = cataloguePage(rows, input.limit);
    return {
      items: page.rows.map(toSelectableItem),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    };
  }
}

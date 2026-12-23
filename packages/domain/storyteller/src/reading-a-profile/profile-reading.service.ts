import type { Db, Tx } from '@offscreen/db';
import type { MemberRole, ProfileKind } from '../db/tables/index.js';
import {
  cataloguePage,
  decodeHistoryCursor,
  encodeHistoryCursor,
  readPageInput,
  type PageOptions,
} from './cursor.rules.js';
import { PROFILE_LIMITS } from '../schemas/storyteller.schema.js';
import { pageLimitSchema, uuidSchema } from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { ProfileRoot } from '../profiles/profile.types.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import {
  accessOf,
  canReadCurrent,
  canReadHistory,
  type ProfileAccess,
} from '../profiles/sharing.rules.js';
import { toListItem, toSelectableItem } from './catalogue.mapper.js';
import type { CatalogueRepository } from './catalogue.repository.js';
import type { ProfilePage, SelectableProfilePage } from './catalogue.types.js';
import { toRevisionView, type RevisionView } from './revision-view.mapper.js';

interface ProfileView {
  id: string;
  kind: ProfileKind;
  isPublic: boolean;
  isArchived: boolean;
  /** The caller's own current role; null for a public reader. */
  role: MemberRole | null;
  head: RevisionView;
}

export type ReadResult<T> =
  { status: 'ok'; value: T } | { status: 'not-available' };

interface RevisionHistoryPage {
  status: 'ok';
  /** Newest first. */
  items: RevisionView[];
  /** Opaque; continues below the last returned revision. Undefined on the last page. */
  nextCursor?: string;
}

const notAvailable = { status: 'not-available' } as const;
const invalidCursor = { status: 'invalid-cursor' } as const;

/**
 * The paged profile lists, ordered by `(created_at, id)`, and single-profile
 * reads. Each single read is one transaction that locks the root FOR SHARE
 * first. Public and archived state live on the root, and membership mutations
 * take it FOR UPDATE first, so a role change, removal, public or archive change
 * waits for the read (or committed before it) and no later statement sees
 * post-revocation data.
 */
export class ProfileReadingService {
  constructor(
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly revisions: Pick<
      RevisionRepository,
      'findHead' | 'findExact' | 'listNewest' | 'listSkillIds' | 'groupSkillIds'
    >,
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
    db: Db,
    actorId: string,
    options: PageOptions & { status?: 'active' | 'archived' } = {},
  ): Promise<ProfilePage | typeof invalidCursor> {
    const input = readPageInput(options);
    if (!input) {
      return invalidCursor;
    }
    const rows = await this.catalogue.listProfiles(db, actorId, {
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
    db: Db,
    actorId: string,
    options: PageOptions = {},
  ): Promise<SelectableProfilePage | typeof invalidCursor> {
    const input = readPageInput(options);
    if (!input) {
      return invalidCursor;
    }
    const rows = await this.catalogue.listSelectable(db, actorId, input);
    const page = cataloguePage(rows, input.limit);
    return {
      items: page.rows.map(toSelectableItem),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
    };
  }

  getProfile(
    db: Db,
    actorId: string,
    profileId: string,
  ): Promise<ReadResult<ProfileView>> {
    return db.transaction(async (tx): Promise<ReadResult<ProfileView>> => {
      const found = await this.lockReadable(tx, actorId, profileId);
      if (!found) {
        return notAvailable;
      }
      const head = await this.revisions.findHead(tx, profileId);
      if (!head) {
        return notAvailable;
      }
      const { root, access } = found;
      return {
        status: 'ok',
        value: {
          id: root.id,
          kind: root.kind,
          isPublic: root.isPublic,
          isArchived: root.isArchived,
          role: access.role,
          head: await this.viewRevision(tx, head),
        },
      };
    });
  }

  /**
   * Complete history for named collaborators, newest first, in pages keyed by
   * the immutable revision number. Each page authorizes again; a public reader
   * gets no history. A revision appended between pages is not in later pages.
   */
  async listHistory(
    db: Db,
    actorId: string,
    profileId: string,
    options: { limit?: number; cursor?: string } = {},
  ): Promise<
    | RevisionHistoryPage
    | { status: 'not-available' }
    | { status: 'invalid-cursor' }
  > {
    const limit = pageLimitSchema.parse(
      options.limit ?? PROFILE_LIMITS.listMax,
    );
    const below =
      options.cursor === undefined
        ? undefined
        : decodeHistoryCursor(options.cursor);
    if (options.cursor !== undefined && below === undefined) {
      return { status: 'invalid-cursor' };
    }
    return db.transaction(async (tx) => {
      const found = await this.lockReadable(tx, actorId, profileId);
      if (!found || !canReadHistory(found.access)) {
        return notAvailable;
      }
      return this.readHistoryPage(tx, profileId, { below, limit });
    });
  }

  /** Exact `(profile, revision)`; a public reader may read only the current head. */
  getRevision(
    db: Db,
    actorId: string,
    profileId: string,
    revisionId: string,
  ): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> {
    return db.transaction(
      async (
        tx,
      ): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> => {
        const found = await this.lockReadable(tx, actorId, profileId);
        if (!found) {
          return notAvailable;
        }
        const row = await this.revisions.findExact(
          tx,
          profileId,
          uuidSchema.parse(revisionId),
        );
        if (!row) {
          return notAvailable;
        }
        if (
          !canReadHistory(found.access) &&
          (await this.revisions.findHead(tx, profileId))?.id !== row.id
        ) {
          return { status: 'stale-revision' };
        }
        return { status: 'ok', value: await this.viewRevision(tx, row) };
      },
    );
  }

  /** The locked root and the actor's access, when the current head is readable. */
  private async lockReadable(
    tx: Tx,
    actorId: string,
    profileId: string,
  ): Promise<{ root: ProfileRoot; access: ProfileAccess } | undefined> {
    const root = await this.profiles.lock(
      tx,
      uuidSchema.parse(profileId),
      'share',
    );
    if (!root) {
      return undefined;
    }
    const role = await this.profiles.findRole(tx, profileId, actorId);
    const access = accessOf(root, role);
    return canReadCurrent(access) ? { root, access } : undefined;
  }

  private async viewRevision(
    tx: Tx,
    row: Parameters<typeof toRevisionView>[0],
  ): Promise<RevisionView> {
    return toRevisionView(row, await this.revisions.listSkillIds(tx, row.id));
  }

  private async readHistoryPage(
    tx: Tx,
    profileId: string,
    page: { below: number | undefined; limit: number },
  ): Promise<RevisionHistoryPage> {
    const rows = await this.revisions.listNewest(tx, profileId, {
      below: page.below,
      limit: page.limit + 1,
    });
    const shown = rows.slice(0, page.limit);
    const last = shown.at(-1);
    const skills = await this.revisions.groupSkillIds(
      tx,
      shown.map((row) => row.id),
    );
    return {
      status: 'ok',
      items: shown.map((row) => toRevisionView(row, skills.get(row.id) ?? [])),
      ...(rows.length > page.limit && last
        ? { nextCursor: encodeHistoryCursor(last.revision) }
        : {}),
    };
  }
}

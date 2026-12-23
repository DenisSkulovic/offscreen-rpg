import type { Db, Tx } from '@offscreen/db';
import type { MemberRole, ProfileKind } from '../db/tables/index.js';
import {
  decodeHistoryCursor,
  encodeHistoryCursor,
} from '../browsing-profiles/cursor.rules.js';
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

/**
 * Single-profile reads. Each is one transaction that locks the root FOR SHARE
 * first. Public and archived state live on the root, and membership mutations
 * take it FOR UPDATE first, so a role change, removal, public or archive change
 * waits for the read (or committed before it) and no later statement sees
 * post-revocation data.
 */
export class ProfileReadingService {
  constructor(
    private readonly db: Db,
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly revisions: Pick<
      RevisionRepository,
      'findHead' | 'findExact' | 'listNewest' | 'listSkillIds' | 'groupSkillIds'
    >,
  ) {}

  getProfile(
    actorId: string,
    profileId: string,
  ): Promise<ReadResult<ProfileView>> {
    return this.db.transaction(async (tx): Promise<ReadResult<ProfileView>> => {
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
    return this.db.transaction(async (tx) => {
      const found = await this.lockReadable(tx, actorId, profileId);
      if (!found || !canReadHistory(found.access)) {
        return notAvailable;
      }
      return this.readHistoryPage(tx, profileId, { below, limit });
    });
  }

  /** Exact `(profile, revision)`; a public reader may read only the current head. */
  getRevision(
    actorId: string,
    profileId: string,
    revisionId: string,
  ): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> {
    return this.db.transaction(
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

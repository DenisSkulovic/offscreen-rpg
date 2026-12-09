import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from '../db/tables/index.js';
import {
  accessOf,
  canReadCurrent,
  canReadHistory,
  type ProfileAccess,
} from './sharing.js';
import type { WriterFacingSettingsV1 } from '../settings/writer-facing.js';
import {
  exactRevision,
  headRevision,
  lockRoot,
  roleOf,
  skillIdsByRevision,
  skillIdsOf,
  type ProfileRoot,
  type RevisionRow,
} from '../db/queries.js';
import { contentOf } from './content.js';
import {
  decodeHistoryCursor,
  encodeHistoryCursor,
  pageLimitSchema,
} from './pages.js';
import { PROFILE_LIMITS, uuidSchema } from './schemas.js';

/** Outward projection: no provenance, receipts or collaborator data. */
export interface RevisionView {
  id: string;
  revision: number;
  name: string;
  description: string;
  body: string;
  presentation: Record<string, string>;
  skillVersionIds: string[];
  creativeDefaults: WriterFacingSettingsV1 | null;
  createdAt: string;
}

export interface ProfileView {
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

const notAvailable = { status: 'not-available' } as const;

function viewOf(row: RevisionRow, skillVersionIds: string[]): RevisionView {
  const content = contentOf(row, skillVersionIds);
  return {
    id: row.id,
    revision: row.revision,
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: content.presentation,
    skillVersionIds,
    creativeDefaults: content.creativeDefaults ?? null,
    createdAt: row.createdAt,
  };
}

/**
 * Every read is one transaction that locks the root FOR SHARE first. Public and
 * archived state live on the root, and membership mutations take it FOR UPDATE
 * first, so a role change, removal, public or archive change waits for the read
 * (or was committed before it) and no later statement sees post-revocation data.
 */
async function authorize(
  tx: Tx,
  actorId: string,
  profileId: string,
): Promise<{ root: ProfileRoot; access: ProfileAccess } | undefined> {
  const root = await lockRoot(tx, uuidSchema.parse(profileId), 'share');
  if (!root) {
    return undefined;
  }
  return {
    root,
    access: accessOf(root, await roleOf(tx, profileId, actorId)),
  };
}

export function getProfile(
  db: Db,
  actorId: string,
  profileId: string,
): Promise<ReadResult<ProfileView>> {
  return db.transaction(async (tx): Promise<ReadResult<ProfileView>> => {
    const found = await authorize(tx, actorId, profileId);
    if (!found) {
      return notAvailable;
    }
    const { root, access } = found;
    if (!canReadCurrent(access)) {
      return notAvailable;
    }
    const head = await headRevision(tx, profileId);
    if (!head) {
      return notAvailable;
    }
    return {
      status: 'ok',
      value: {
        id: root.id,
        kind: root.kind,
        isPublic: root.isPublic,
        isArchived: root.isArchived,
        role: access.role,
        head: viewOf(head, await skillIdsOf(tx, head.id)),
      },
    };
  });
}

export interface RevisionHistoryPage {
  status: 'ok';
  /** Newest first. */
  items: RevisionView[];
  /** Opaque; continues below the last returned revision. Undefined on the last page. */
  nextCursor?: string;
}

/**
 * Complete history for named collaborators, newest first, in pages keyed by
 * the immutable revision number. Each page authorizes again; a public reader
 * gets no history. A revision appended between pages is not in later pages.
 */
export async function listProfileHistory(
  db: Db,
  actorId: string,
  profileId: string,
  options: { limit?: number; cursor?: string } = {},
): Promise<
  | RevisionHistoryPage
  | { status: 'not-available' }
  | { status: 'invalid-cursor' }
> {
  const limit = pageLimitSchema.parse(options.limit ?? PROFILE_LIMITS.listMax);
  const below =
    options.cursor === undefined
      ? undefined
      : decodeHistoryCursor(options.cursor);
  if (options.cursor !== undefined && below === undefined) {
    return { status: 'invalid-cursor' };
  }
  return db.transaction(
    async (tx): Promise<RevisionHistoryPage | { status: 'not-available' }> => {
      const found = await authorize(tx, actorId, profileId);
      if (!found || !canReadHistory(found.access)) {
        return notAvailable;
      }
      const rows = await tx
        .select()
        .from(storytellerProfileRevision)
        .where(
          and(
            eq(storytellerProfileRevision.profileId, profileId),
            below === undefined
              ? undefined
              : lt(storytellerProfileRevision.revision, below),
          ),
        )
        .orderBy(desc(storytellerProfileRevision.revision))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      const skills = await skillIdsByRevision(
        tx,
        page.map((row) => row.id),
      );
      return {
        status: 'ok',
        items: page.map((row) => viewOf(row, skills.get(row.id) ?? [])),
        ...(rows.length > limit && last
          ? { nextCursor: encodeHistoryCursor(last.revision) }
          : {}),
      };
    },
  );
}

/** Exact `(profile, revision)`; a public reader may read only the current head. */
export function getProfileRevision(
  db: Db,
  actorId: string,
  profileId: string,
  revisionId: string,
): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> {
  return db.transaction(
    async (
      tx,
    ): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> => {
      const found = await authorize(tx, actorId, profileId);
      if (!found || !canReadCurrent(found.access)) {
        return notAvailable;
      }
      const row = await exactRevision(
        tx,
        profileId,
        uuidSchema.parse(revisionId),
      );
      if (!row) {
        return notAvailable;
      }
      if (!canReadHistory(found.access)) {
        const head = await headRevision(tx, profileId);
        if (head?.id !== row.id) {
          return { status: 'stale-revision' };
        }
      }
      return {
        status: 'ok',
        value: viewOf(row, await skillIdsOf(tx, row.id)),
      };
    },
  );
}

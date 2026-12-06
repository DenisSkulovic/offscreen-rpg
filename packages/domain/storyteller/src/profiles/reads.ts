import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from '../db/tables.js';
import type { Db, Executor, Tx } from '../db/types.js';
import {
  canReadCurrent,
  canReadHistory,
  type ProfileAccess,
} from '../sharing.js';
import type { WriterFacingSettingsV1 } from '../settings/writer-facing.js';
import {
  accessOf,
  contentOf,
  exactRevision,
  headRevision,
  lockRoot,
  roleOf,
  skillIdsOf,
  type ProfileRoot,
  type RevisionRow,
} from './queries.js';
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

async function viewOf(db: Executor, row: RevisionRow): Promise<RevisionView> {
  const skillVersionIds = await skillIdsOf(db, row.id);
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
  if (!root) return undefined;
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
    if (!found) return notAvailable;
    const { root, access } = found;
    const head = await headRevision(tx, profileId);
    if (!canReadCurrent(access) || !head) return notAvailable;
    return {
      status: 'ok',
      value: {
        id: root.id,
        kind: root.kind,
        isPublic: root.isPublic,
        isArchived: root.isArchived,
        role: access.role,
        head: await viewOf(tx, head),
      },
    };
  });
}

/** Full history for named collaborators only; a public reader gets no history. */
export function listProfileHistory(
  db: Db,
  actorId: string,
  profileId: string,
  limit: number = PROFILE_LIMITS.listMax,
): Promise<ReadResult<RevisionView[]>> {
  return db.transaction(async (tx): Promise<ReadResult<RevisionView[]>> => {
    const found = await authorize(tx, actorId, profileId);
    if (!found || !canReadHistory(found.access)) return notAvailable;
    const rows = await tx
      .select()
      .from(storytellerProfileRevision)
      .where(eq(storytellerProfileRevision.profileId, profileId))
      .orderBy(sql`${storytellerProfileRevision.revision} desc`)
      .limit(Math.min(Math.max(limit, 1), PROFILE_LIMITS.listMax));
    return {
      status: 'ok',
      value: await Promise.all(rows.map((row) => viewOf(tx, row))),
    };
  });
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
      if (!found || !canReadCurrent(found.access)) return notAvailable;
      const row = await exactRevision(
        tx,
        profileId,
        uuidSchema.parse(revisionId),
      );
      if (!row) return notAvailable;
      if (!canReadHistory(found.access)) {
        const head = await headRevision(tx, profileId);
        if (head?.id !== row.id) return { status: 'stale-revision' };
      }
      return { status: 'ok', value: await viewOf(tx, row) };
    },
  );
}

export interface ProfileListItem {
  id: string;
  kind: ProfileKind;
  role: MemberRole | null;
  isPublic: boolean;
  name: string;
  description: string;
}

export interface ProfilePage {
  items: ProfileListItem[];
  /** Opaque keyset cursor; undefined on the last page. */
  nextCursor?: string;
}

const encodeCursor = (createdAt: string, id: string) =>
  Buffer.from(JSON.stringify([createdAt, id])).toString('base64url');

function decodeCursor(cursor: string): [string, string] | undefined {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    );
    if (
      Array.isArray(value) &&
      typeof value[0] === 'string' &&
      typeof value[1] === 'string'
    )
      return [value[0], uuidSchema.parse(value[1])];
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Active catalogue: built-ins, the caller's own and shared profiles, and public
 * ones, with the current head's metadata. Authorization is in the WHERE clause;
 * keyset order is `(created_at, id)`; the page size has a server maximum.
 */
export async function listProfiles(
  db: Db,
  actorId: string,
  options: { limit?: number; cursor?: string } = {},
): Promise<ProfilePage | { status: 'invalid-cursor' }> {
  const limit = Math.min(
    Math.max(options.limit ?? PROFILE_LIMITS.listMax, 1),
    PROFILE_LIMITS.listMax,
  );
  const after =
    options.cursor === undefined ? undefined : decodeCursor(options.cursor);
  if (options.cursor !== undefined && !after)
    return { status: 'invalid-cursor' };

  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const m = storytellerProfileMember;
  const pageQuery = (tx: Tx) =>
    tx
      .select({
        id: p.id,
        kind: p.kind,
        isPublic: p.isPublic,
        createdAt: p.createdAt,
        role: m.role,
        name: r.name,
        description: r.description,
      })
      .from(p)
      .leftJoin(m, and(eq(m.profileId, p.id), eq(m.userId, actorId)))
      .innerJoin(
        r,
        and(
          eq(r.profileId, p.id),
          eq(
            r.revision,
            sql`(select max(h.revision) from ${r} h where h.profile_id = ${p.id})`,
          ),
        ),
      )
      .where(
        and(
          eq(p.isArchived, false),
          or(
            eq(p.kind, 'builtin'),
            eq(p.isPublic, true),
            sql`${m.userId} is not null`,
          ),
          after
            ? sql`(${p.createdAt}, ${p.id}) > (${after[0]}::timestamptz, ${after[1]}::uuid)`
            : undefined,
        ),
      )
      .orderBy(asc(p.createdAt), asc(p.id))
      .limit(limit + 1);
  // Candidates first, then their roots FOR SHARE (id order), then the page again: the
  // second statement's snapshot is taken after the locks, so a membership, public or
  // archive change committed before them is seen and a later one waits for this read.
  const rows = await db.transaction(async (tx) => {
    const candidates = await pageQuery(tx);
    if (candidates.length === 0) return candidates;
    await tx
      .select({ id: p.id })
      .from(p)
      .where(
        inArray(
          p.id,
          candidates.map((row) => row.id),
        ),
      )
      .orderBy(asc(p.id))
      .for('share');
    return pageQuery(tx);
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      id: row.id,
      kind: row.kind,
      role: row.role,
      isPublic: row.isPublic,
      name: row.name,
      description: row.description,
    })),
    ...(rows.length > limit && last
      ? { nextCursor: encodeCursor(last.createdAt, last.id) }
      : {}),
  };
}

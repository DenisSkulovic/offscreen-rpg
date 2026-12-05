import { and, asc, eq, or, sql } from 'drizzle-orm';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from '../db/tables.js';
import type { Db } from '../db/types.js';
import {
  canReadCurrent,
  canReadHistory,
  type ProfileAccess,
} from '../sharing.js';
import {
  accessOf,
  exactRevision,
  headRevision,
  roleOf,
  skillIdsOf,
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

async function viewOf(db: Db, row: RevisionRow): Promise<RevisionView> {
  return {
    id: row.id,
    revision: row.revision,
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: row.presentation as Record<string, string>,
    skillVersionIds: await skillIdsOf(db, row.id),
    createdAt: row.createdAt,
  };
}

async function authorize(
  db: Db,
  actorId: string,
  profileId: string,
): Promise<ProfileAccess | undefined> {
  const [root] = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, uuidSchema.parse(profileId)));
  if (!root) return undefined;
  return accessOf(root, await roleOf(db, profileId, actorId));
}

export async function getProfile(
  db: Db,
  actorId: string,
  profileId: string,
): Promise<ReadResult<ProfileView>> {
  const [root] = await db
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, uuidSchema.parse(profileId)));
  if (!root) return notAvailable;
  const access = accessOf(root, await roleOf(db, profileId, actorId));
  const head = await headRevision(db, profileId);
  if (!canReadCurrent(access) || !head) return notAvailable;
  return {
    status: 'ok',
    value: {
      id: root.id,
      kind: root.kind,
      isPublic: root.isPublic,
      isArchived: root.isArchived,
      role: access.role,
      head: await viewOf(db, head),
    },
  };
}

/** Full history for named collaborators only; a public reader gets no history. */
export async function listProfileHistory(
  db: Db,
  actorId: string,
  profileId: string,
  limit: number = PROFILE_LIMITS.listMax,
): Promise<ReadResult<RevisionView[]>> {
  const access = await authorize(db, actorId, profileId);
  if (!access || !canReadHistory(access)) return notAvailable;
  const rows = await db
    .select()
    .from(storytellerProfileRevision)
    .where(eq(storytellerProfileRevision.profileId, profileId))
    .orderBy(sql`${storytellerProfileRevision.revision} desc`)
    .limit(Math.min(Math.max(limit, 1), PROFILE_LIMITS.listMax));
  return {
    status: 'ok',
    value: await Promise.all(rows.map((row) => viewOf(db, row))),
  };
}

/** Exact `(profile, revision)`; a public reader may read only the current head. */
export async function getProfileRevision(
  db: Db,
  actorId: string,
  profileId: string,
  revisionId: string,
): Promise<ReadResult<RevisionView> | { status: 'stale-revision' }> {
  const access = await authorize(db, actorId, profileId);
  if (!access || !canReadCurrent(access)) return notAvailable;
  const row = await exactRevision(db, profileId, uuidSchema.parse(revisionId));
  if (!row) return notAvailable;
  if (!canReadHistory(access)) {
    const head = await headRevision(db, profileId);
    if (head?.id !== row.id) return { status: 'stale-revision' };
  }
  return { status: 'ok', value: await viewOf(db, row) };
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
  const rows = await db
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

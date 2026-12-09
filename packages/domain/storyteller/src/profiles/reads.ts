import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Executor, Tx } from '@offscreen/db';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from '../db/tables.js';
import {
  canReadCurrent,
  canReadHistory,
  type ProfileAccess,
} from '../sharing.js';
import type { WriterFacingSettingsV1 } from '../settings/writer-facing.js';
import { builtinRootId } from '../builtins/digest.js';
import type { ProfilePin } from '../profile-use.js';
import {
  accessOf,
  contentOf,
  creativeDefaultsOf,
  exactRevision,
  headRevision,
  lockRoot,
  roleOf,
  skillIdsOf,
  type ProfileRoot,
  type RevisionRow,
} from './queries.js';
import { bodySha256, PROFILE_LIMITS, uuidSchema } from './schemas.js';

/** Platform default built-in profile key (E2 §3). */
export const DEFAULT_BUILTIN_KEY = 'novelist' as const;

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
    const head = await headRevision(tx, profileId);
    if (!canReadCurrent(access) || !head) {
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
        head: await viewOf(tx, head),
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

const historyLimitSchema = z.number().int().min(1).max(PROFILE_LIMITS.listMax);

const encodeHistoryCursor = (revision: number) =>
  Buffer.from(String(revision), 'utf8').toString('base64url');

function decodeHistoryCursor(cursor: string): number | undefined {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const revision = Number(text);
  return /^[1-9][0-9]{0,9}$/.test(text) && revision <= 2_147_483_647
    ? revision
    : undefined;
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
  const limit = historyLimitSchema.parse(
    options.limit ?? PROFILE_LIMITS.listMax,
  );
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
      return {
        status: 'ok',
        items: await Promise.all(page.map((row) => viewOf(tx, row))),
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
    ) {
      return [value[0], uuidSchema.parse(value[1])];
    }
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
  if (options.cursor !== undefined && !after) {
    return { status: 'invalid-cursor' };
  }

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
    if (candidates.length === 0) {
      return candidates;
    }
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

export interface SelectableProfileListItem {
  profileId: string;
  headRevisionId: string;
  kind: ProfileKind;
  builtinKey: string | null;
  name: string;
  description: string;
  presentation: Record<string, string>;
  creativeDefaults: WriterFacingSettingsV1 | null;
}

export interface SelectableProfilePage {
  items: SelectableProfileListItem[];
  /** Opaque keyset cursor; undefined on the last page. */
  nextCursor?: string;
}

/** Authorization predicate shared with `listSelectableProfiles` (unit-tested SQL shape). */
export function selectableProfilesAuthorizationWhere() {
  const p = storytellerProfile;
  const m = storytellerProfileMember;
  return and(
    eq(p.isArchived, false),
    or(eq(p.kind, 'builtin'), eq(m.role, 'OWNER')),
  );
}

export type DefaultProfileResult =
  | { status: 'unavailable' }
  | ({
      status: 'available';
      pin: ProfilePin;
    } & Pick<
      SelectableProfileListItem,
      | 'kind'
      | 'builtinKey'
      | 'name'
      | 'description'
      | 'presentation'
      | 'creativeDefaults'
    >);

function headRevisionJoin(profile: typeof storytellerProfile) {
  const r = storytellerProfileRevision;
  return and(
    eq(r.profileId, profile.id),
    eq(
      r.revision,
      sql`(select max(h.revision) from ${r} h where h.profile_id = ${profile.id})`,
    ),
  );
}

/**
 * Profiles a player may newly select: active built-ins and custom profiles they
 * own, with exact head revision metadata in one query (E2 §3.1 step 5).
 */
export async function listSelectableProfiles(
  db: Db,
  actorId: string,
  options: { limit?: number; cursor?: string } = {},
): Promise<SelectableProfilePage | { status: 'invalid-cursor' }> {
  const limit = Math.min(
    Math.max(options.limit ?? PROFILE_LIMITS.listMax, 1),
    PROFILE_LIMITS.listMax,
  );
  const after =
    options.cursor === undefined ? undefined : decodeCursor(options.cursor);
  if (options.cursor !== undefined && !after) {
    return { status: 'invalid-cursor' };
  }

  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const m = storytellerProfileMember;
  const pageQuery = (tx: Tx) =>
    tx
      .select({
        profileId: p.id,
        headRevisionId: r.id,
        kind: p.kind,
        builtinKey: p.builtinKey,
        createdAt: p.createdAt,
        name: r.name,
        description: r.description,
        presentation: r.presentation,
        creativeDefaults: r.creativeDefaults,
      })
      .from(p)
      .leftJoin(m, and(eq(m.profileId, p.id), eq(m.userId, actorId)))
      .innerJoin(r, headRevisionJoin(p))
      .where(
        and(
          selectableProfilesAuthorizationWhere(),
          after
            ? sql`(${p.createdAt}, ${p.id}) > (${after[0]}::timestamptz, ${after[1]}::uuid)`
            : undefined,
        ),
      )
      .orderBy(asc(p.createdAt), asc(p.id))
      .limit(limit + 1);
  const rows = await db.transaction(async (tx) => {
    const candidates = await pageQuery(tx);
    if (candidates.length === 0) {
      return candidates;
    }
    await tx
      .select({ id: p.id })
      .from(p)
      .where(
        inArray(
          p.id,
          candidates.map((row) => row.profileId),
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
      profileId: row.profileId,
      headRevisionId: row.headRevisionId,
      kind: row.kind,
      builtinKey: row.builtinKey,
      name: row.name,
      description: row.description,
      presentation: row.presentation as Record<string, string>,
      creativeDefaults: creativeDefaultsOf(row.creativeDefaults),
    })),
    ...(rows.length > limit && last
      ? { nextCursor: encodeCursor(last.createdAt, last.profileId) }
      : {}),
  };
}

/**
 * Default selection is the active `novelist` head only; never another profile.
 */
export async function defaultProfile(db: Db): Promise<DefaultProfileResult> {
  const profileId = builtinRootId(DEFAULT_BUILTIN_KEY);
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const [row] = await db
    .select({
      profileId: p.id,
      kind: p.kind,
      builtinKey: p.builtinKey,
      isArchived: p.isArchived,
      headRevisionId: r.id,
      name: r.name,
      description: r.description,
      body: r.body,
      bodySha256: r.bodySha256,
      presentation: r.presentation,
      creativeDefaults: r.creativeDefaults,
    })
    .from(p)
    .innerJoin(r, headRevisionJoin(p))
    .where(and(eq(p.id, profileId), eq(p.builtinKey, DEFAULT_BUILTIN_KEY)))
    .limit(1);
  if (!row || row.isArchived) {
    return { status: 'unavailable' };
  }
  if (bodySha256(row.body) !== row.bodySha256) {
    return { status: 'unavailable' };
  }
  let creativeDefaults: WriterFacingSettingsV1 | null;
  try {
    creativeDefaults = creativeDefaultsOf(row.creativeDefaults);
  } catch {
    return { status: 'unavailable' };
  }
  return {
    status: 'available',
    pin: { profileId: row.profileId, revisionId: row.headRevisionId },
    kind: row.kind,
    builtinKey: row.builtinKey,
    name: row.name,
    description: row.description,
    presentation: row.presentation as Record<string, string>,
    creativeDefaults,
  };
}

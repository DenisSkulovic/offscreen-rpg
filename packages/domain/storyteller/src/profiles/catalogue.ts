import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from '../db/tables/index.js';
import { builtinRootId } from '../builtins/digest.js';
import type { ProfilePin } from './selection.js';
import type { WriterFacingSettingsV1 } from '../settings/writer-facing.js';
import { creativeDefaultsOf, presentationOf } from './content.js';
import {
  cataloguePage,
  decodeCatalogueCursor,
  pageLimitSchema,
  type PageOptions,
} from './pages.js';
import { bodySha256, PROFILE_LIMITS } from './schemas.js';

/*
 * Catalogue reads. Each page is one SQL statement at the default isolation
 * level: eligibility is filtered and the head revision joined before the
 * keyset limit, so the page is authorized at that statement's committed
 * snapshot. No root lock: a revocation committed before the snapshot is
 * honored, and one in flight neither delays the page nor recalls it. Entries
 * grant nothing; single-profile reads, copy and selection authorize again.
 */

/** Platform default built-in profile key (E2 §3). */
export const DEFAULT_BUILTIN_KEY = 'novelist' as const;

/** Validated page size and keyset position, before any SQL. */
function pageInput(
  options: PageOptions,
): { limit: number; after: SQL | undefined } | undefined {
  const limit = pageLimitSchema.parse(options.limit ?? PROFILE_LIMITS.listMax);
  if (options.cursor === undefined) {
    return { limit, after: undefined };
  }
  const after = decodeCatalogueCursor(options.cursor);
  if (!after) {
    return undefined;
  }
  const p = storytellerProfile;
  return {
    limit,
    after: sql`(${p.createdAt}, ${p.id}) > (${after[0]}::timestamptz, ${after[1]}::uuid)`,
  };
}

const invalidCursor = { status: 'invalid-cursor' } as const;

function headRevisionJoin() {
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  return and(
    eq(r.profileId, p.id),
    eq(
      r.revision,
      sql`(select max(h.revision) from ${r} h where h.profile_id = ${p.id})`,
    ),
  );
}

const actorMembership = (actorId: string) =>
  and(
    eq(storytellerProfileMember.profileId, storytellerProfile.id),
    eq(storytellerProfileMember.userId, actorId),
  );

interface ProfileListItem {
  id: string;
  kind: ProfileKind;
  /** The caller's own current role; null for a built-in or public entry. */
  role: MemberRole | null;
  isPublic: boolean;
  isArchived: boolean;
  headRevisionId: string;
  headRevision: number;
  name: string;
  description: string;
}

interface ProfilePage {
  items: ProfileListItem[];
  /** Opaque keyset cursor; undefined on the last page. */
  nextCursor?: string;
}

/**
 * `active` (default): built-ins, the caller's own and shared profiles and
 * public ones. `archived`: only archived custom profiles the caller owns or
 * co-owns. Ordered by `(created_at, id)`.
 */
export async function listProfiles(
  db: Db,
  actorId: string,
  options: PageOptions & { status?: 'active' | 'archived' } = {},
): Promise<ProfilePage | typeof invalidCursor> {
  const input = pageInput(options);
  if (!input) {
    return invalidCursor;
  }
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const m = storytellerProfileMember;
  const eligible =
    options.status === 'archived'
      ? and(eq(p.isArchived, true), eq(p.kind, 'custom'), eq(m.role, 'OWNER'))
      : and(
          eq(p.isArchived, false),
          or(
            eq(p.kind, 'builtin'),
            eq(p.isPublic, true),
            sql`${m.userId} is not null`,
          ),
        );
  const rows = await db
    .select({
      id: p.id,
      createdAt: p.createdAt,
      kind: p.kind,
      role: m.role,
      isPublic: p.isPublic,
      isArchived: p.isArchived,
      headRevisionId: r.id,
      headRevision: r.revision,
      name: r.name,
      description: r.description,
    })
    .from(p)
    .leftJoin(m, actorMembership(actorId))
    .innerJoin(r, headRevisionJoin())
    .where(and(eligible, input.after))
    .orderBy(asc(p.createdAt), asc(p.id))
    .limit(input.limit + 1);
  const page = cataloguePage(rows, input.limit);
  return {
    items: page.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      role: row.role,
      isPublic: row.isPublic,
      isArchived: row.isArchived,
      headRevisionId: row.headRevisionId,
      headRevision: row.headRevision,
      name: row.name,
      description: row.description,
    })),
    ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
  };
}

export interface SelectableProfileListItem {
  profileId: string;
  headRevisionId: string;
  /** The head's revision number: what a start names with the profile (SP-11). */
  headRevision: number;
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

/**
 * Profiles a player may newly select: active built-ins and custom profiles they
 * own, with exact head revision metadata (E2 §3.1 step 5). Advisory only:
 * selection itself authorizes again in the consuming transaction.
 */
export async function listSelectableProfiles(
  db: Db,
  actorId: string,
  options: PageOptions = {},
): Promise<SelectableProfilePage | typeof invalidCursor> {
  const input = pageInput(options);
  if (!input) {
    return invalidCursor;
  }
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const m = storytellerProfileMember;
  const rows = await db
    .select({
      id: p.id,
      createdAt: p.createdAt,
      headRevisionId: r.id,
      headRevision: r.revision,
      kind: p.kind,
      builtinKey: p.builtinKey,
      name: r.name,
      description: r.description,
      presentation: r.presentation,
      creativeDefaults: r.creativeDefaults,
    })
    .from(p)
    .leftJoin(m, actorMembership(actorId))
    .innerJoin(r, headRevisionJoin())
    .where(
      and(
        eq(p.isArchived, false),
        or(eq(p.kind, 'builtin'), eq(m.role, 'OWNER')),
        input.after,
      ),
    )
    .orderBy(asc(p.createdAt), asc(p.id))
    .limit(input.limit + 1);
  const page = cataloguePage(rows, input.limit);
  return {
    items: page.rows.map((row) => ({
      profileId: row.id,
      headRevisionId: row.headRevisionId,
      headRevision: row.headRevision,
      kind: row.kind,
      builtinKey: row.builtinKey,
      name: row.name,
      description: row.description,
      presentation: presentationOf(row.presentation),
      creativeDefaults: creativeDefaultsOf(row.creativeDefaults),
    })),
    ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
  };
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

/**
 * Default selection is the active `novelist` head only; never another profile.
 * Advisory: selecting the returned pin authorizes again.
 */
export async function defaultProfile(
  db: Executor,
): Promise<DefaultProfileResult> {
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
    .innerJoin(r, headRevisionJoin())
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
    presentation: presentationOf(row.presentation),
    creativeDefaults,
  };
}

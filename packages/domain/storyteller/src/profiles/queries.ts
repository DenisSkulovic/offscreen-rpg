import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  skillVersion,
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
  type MemberRole,
} from '../db/tables.js';
import type { ProfileAccess } from '../sharing.js';
import {
  canonicalCreativeDefaults,
  writerFacingSettingsSchema,
  type WriterFacingSettingsV1,
} from '../settings/writer-facing.js';
import { bodySha256, type ProfileContent } from './schemas.js';

export function creativeDefaultsOf(
  stored: unknown,
): WriterFacingSettingsV1 | null {
  if (stored === null) {
    return null;
  }
  const parsed = writerFacingSettingsSchema.safeParse(stored);
  if (!parsed.success) {
    throw new Error('profile revision creative defaults failed validation');
  }
  return canonicalCreativeDefaults(parsed.data);
}

export type ProfileRoot = typeof storytellerProfile.$inferSelect;
export type RevisionRow = typeof storytellerProfileRevision.$inferSelect;

/**
 * Lock the stable profile root. `update` serializes every mutation of the profile
 * (revisions, members, archive); `share` is for readers that must not race a
 * mutation (new selection, clone source).
 */
export async function lockRoot(
  tx: Tx,
  profileId: string,
  mode: 'update' | 'share',
): Promise<ProfileRoot | undefined> {
  const [root] = await tx
    .select()
    .from(storytellerProfile)
    .where(eq(storytellerProfile.id, profileId))
    .for(mode);
  return root;
}

export async function roleOf(
  ex: Executor,
  profileId: string,
  userId: string,
): Promise<MemberRole | null> {
  const [row] = await ex
    .select({ role: storytellerProfileMember.role })
    .from(storytellerProfileMember)
    .where(
      and(
        eq(storytellerProfileMember.profileId, profileId),
        eq(storytellerProfileMember.userId, userId),
      ),
    );
  return row?.role ?? null;
}

export const accessOf = (
  root: ProfileRoot,
  role: MemberRole | null,
): ProfileAccess => ({
  kind: root.kind,
  isPublic: root.isPublic,
  isArchived: root.isArchived,
  role,
});

/** The head is the highest revision of the profile; callers hold the root lock. */
export async function headRevision(
  ex: Executor,
  profileId: string,
): Promise<RevisionRow | undefined> {
  const [row] = await ex
    .select()
    .from(storytellerProfileRevision)
    .where(eq(storytellerProfileRevision.profileId, profileId))
    .orderBy(desc(storytellerProfileRevision.revision))
    .limit(1);
  return row;
}

/** Exact `(profile, revision id)` lookup; never falls back to the head. */
export async function exactRevision(
  ex: Executor,
  profileId: string,
  revisionId: string,
): Promise<RevisionRow | undefined> {
  const [row] = await ex
    .select()
    .from(storytellerProfileRevision)
    .where(
      and(
        eq(storytellerProfileRevision.profileId, profileId),
        eq(storytellerProfileRevision.id, revisionId),
      ),
    );
  return row;
}

export async function skillIdsOf(
  ex: Executor,
  revisionId: string,
): Promise<string[]> {
  const rows = await ex
    .select({ id: storytellerProfileRevisionSkill.skillVersionId })
    .from(storytellerProfileRevisionSkill)
    .where(eq(storytellerProfileRevisionSkill.profileRevisionId, revisionId));
  return rows.map((row) => row.id).sort();
}

export async function allSkillVersionsExist(
  tx: Tx,
  ids: readonly string[],
): Promise<boolean> {
  if (ids.length === 0) {
    return true;
  }
  const rows = await tx
    .select({ id: skillVersion.id })
    .from(skillVersion)
    .where(inArray(skillVersion.id, [...ids]));
  return rows.length === ids.length;
}

export function contentOf(
  row: RevisionRow,
  skillVersionIds: string[],
): ProfileContent {
  return {
    name: row.name,
    description: row.description,
    body: row.body,
    presentation: row.presentation as Record<string, string>,
    skillVersionIds,
    creativeDefaults: creativeDefaultsOf(row.creativeDefaults),
  };
}

/** Append one immutable revision and its skill rows in the caller's transaction. */
export async function insertRevision(
  tx: Tx,
  input: {
    revisionId: string;
    profileId: string;
    revision: number;
    content: ProfileContent;
    createdBy: string;
  },
): Promise<void> {
  const { content } = input;
  await tx.insert(storytellerProfileRevision).values({
    id: input.revisionId,
    profileId: input.profileId,
    revision: input.revision,
    name: content.name,
    description: content.description,
    body: content.body,
    bodySha256: bodySha256(content.body),
    presentation: content.presentation,
    creativeDefaults: content.creativeDefaults ?? null,
    createdBy: input.createdBy,
  });
  if (content.skillVersionIds.length > 0) {
    await tx.insert(storytellerProfileRevisionSkill).values(
      content.skillVersionIds.map((skillVersionId) => ({
        profileRevisionId: input.revisionId,
        skillVersionId,
      })),
    );
  }
}

export interface ReceiptKey {
  actorId: string;
  /** Locked scope of a mutation of an existing profile; null for create and clone. */
  profileId: string | null;
  action: string;
  requestKey: string;
}

export type ReceiptRow = typeof storytellerProfileReceipt.$inferSelect;

export async function findReceipt(
  tx: Tx,
  key: ReceiptKey,
): Promise<ReceiptRow | undefined> {
  const [row] = await tx
    .select()
    .from(storytellerProfileReceipt)
    .where(
      and(
        eq(storytellerProfileReceipt.actorId, key.actorId),
        eq(storytellerProfileReceipt.action, key.action),
        eq(storytellerProfileReceipt.requestKey, key.requestKey),
        key.profileId === null
          ? sql`${storytellerProfileReceipt.profileId} is null`
          : eq(storytellerProfileReceipt.profileId, key.profileId),
      ),
    );
  return row;
}

/** Insert the receipt; false when a concurrent writer already holds the key. */
export async function insertReceipt(
  tx: Tx,
  key: ReceiptKey,
  digest: string,
  result: { profileId: string; revisionId: string | null },
): Promise<boolean> {
  const inserted = await tx
    .insert(storytellerProfileReceipt)
    .values({
      id: crypto.randomUUID(),
      ...key,
      requestDigest: digest,
      resultProfileId: result.profileId,
      resultRevisionId: result.revisionId,
    })
    .onConflictDoNothing()
    .returning({ id: storytellerProfileReceipt.id });
  return inserted.length === 1;
}

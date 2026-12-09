// Shared Storyteller persistence primitives: root and revision lookups, roles,
// revision-skill links, the revision writer and receipts. Business transactions
// stay with their operations.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { bodySha256, type ProfileContent } from '../profiles/schemas.js';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
  type MemberRole,
} from './tables/index.js';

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

/**
 * Skill versions of each given revision in one statement: sorted ids per
 * revision, and an empty list for a revision without skills.
 */
export async function skillIdsByRevision(
  ex: Executor,
  revisionIds: readonly string[],
): Promise<Map<string, string[]>> {
  const grouped = new Map<string, string[]>(revisionIds.map((id) => [id, []]));
  if (revisionIds.length === 0) {
    return grouped;
  }
  const rows = await ex
    .select({
      revisionId: storytellerProfileRevisionSkill.profileRevisionId,
      id: storytellerProfileRevisionSkill.skillVersionId,
    })
    .from(storytellerProfileRevisionSkill)
    .where(
      inArray(storytellerProfileRevisionSkill.profileRevisionId, [
        ...revisionIds,
      ]),
    );
  for (const row of rows) {
    grouped.get(row.revisionId)?.push(row.id);
  }
  for (const ids of grouped.values()) {
    ids.sort();
  }
  return grouped;
}

/** Append `content` as the revision after `head` (or revision 1); returns its id. */
export async function appendRevision(
  tx: Tx,
  input: {
    profileId: string;
    head: RevisionRow | undefined;
    content: ProfileContent;
    createdBy: string;
  },
): Promise<string> {
  const { profileId, head, content, createdBy } = input;
  // Root writers alone advance the number; refuse rather than wrap.
  if (head && head.revision >= 2_147_483_647) {
    throw new Error('profile revision counter exhausted');
  }
  const revisionId = crypto.randomUUID();
  await tx.insert(storytellerProfileRevision).values({
    id: revisionId,
    profileId,
    revision: (head?.revision ?? 0) + 1,
    name: content.name,
    description: content.description,
    body: content.body,
    bodySha256: bodySha256(content.body),
    presentation: content.presentation,
    creativeDefaults: content.creativeDefaults ?? null,
    createdBy,
  });
  if (content.skillVersionIds.length > 0) {
    await tx.insert(storytellerProfileRevisionSkill).values(
      content.skillVersionIds.map((skillVersionId) => ({
        profileRevisionId: revisionId,
        skillVersionId,
      })),
    );
  }
  return revisionId;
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

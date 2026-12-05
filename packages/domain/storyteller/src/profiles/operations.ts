import { and, count, eq, inArray } from 'drizzle-orm';
import {
  skillVersion,
  storytellerProfile,
  storytellerProfileMember,
  type MemberRole,
} from '../db/tables.js';
import type { Db, Tx } from '../db/types.js';
import { canEdit, canManage, type ProfileAccess } from '../sharing.js';
import {
  accessOf,
  allSkillVersionsExist,
  contentOf,
  exactRevision,
  findReceipt,
  headRevision,
  insertReceipt,
  insertRevision,
  lockRoot,
  roleOf,
  skillIdsOf,
  type ProfileRoot,
  type RevisionRow,
} from './queries.js';
import {
  inTransaction,
  Rollback,
  type MutationResult,
  type Refusal,
} from './results.js';
import {
  PROFILE_ROOT_NAMESPACE,
  normalizeContent,
  profileContentSchema,
  requestDigest,
  requestKeySchema,
  uuidSchema,
  uuidV5,
  type ProfileContent,
} from './schemas.js';
import { canonicalJson } from '../canonical.js';

/**
 * Shared shape of every mutation of an existing profile, in this exact order:
 *   1. lock the root FOR UPDATE;
 *   2. authorize the actor's current role (failure is `not-available`; no
 *      receipt content is disclosed to a caller who lost access);
 *   3. receipt lookup by actor, profile, action and key: same digest returns the
 *      stored result before any revision check, a different digest conflicts;
 *   4. the operation's own check (expected revision CAS, last owner) and writes;
 *   5. the receipt, in the same transaction.
 */
async function mutateExisting(
  db: Db,
  input: {
    actorId: string;
    profileId: string;
    action: string;
    requestKey: string;
    digest: string;
    allow: (access: ProfileAccess) => boolean;
  },
  apply: (
    tx: Tx,
    root: ProfileRoot,
  ) => Promise<
    | { status: 'ok'; revisionId: string | null }
    | Exclude<MutationResult, { status: 'applied' }>
  >,
): Promise<MutationResult> {
  return inTransaction(() =>
    db.transaction(async (tx): Promise<MutationResult> => {
      // 1. Serialize on the profile root.
      const root = await lockRoot(tx, input.profileId, 'update');
      if (!root) return { status: 'not-available' };

      // 2. Current authority, before any receipt content is revealed.
      const role = await roleOf(tx, input.profileId, input.actorId);
      if (!input.allow(accessOf(root, role)))
        return { status: 'not-available' };

      // 3. A lost acknowledgement retried by a still-authorized caller succeeds.
      const key = {
        actorId: input.actorId,
        profileId: input.profileId,
        action: input.action,
        requestKey: input.requestKey,
      };
      const receipt = await findReceipt(tx, key);
      if (receipt) {
        if (receipt.requestDigest !== input.digest)
          return { status: 'operation-conflict' };
        return {
          status: 'applied',
          profileId: receipt.resultProfileId,
          revisionId: receipt.resultRevisionId,
          replayed: true,
        };
      }

      // 4. The operation's own check and writes.
      const outcome = await apply(tx, root);
      if (outcome.status !== 'ok') return outcome;

      // 5. Receipt with the writes; the root lock makes a loser impossible.
      const stored = await insertReceipt(tx, key, input.digest, {
        profileId: input.profileId,
        revisionId: outcome.revisionId,
      });
      if (!stored) throw new Rollback({ status: 'operation-conflict' });
      return {
        status: 'applied',
        profileId: input.profileId,
        revisionId: outcome.revisionId,
        replayed: false,
      };
    }),
  ) as Promise<MutationResult>;
}

/* ---------- Create ---------- */

export interface CreateProfileInput {
  actorId: string;
  requestKey: string;
  content: ProfileContent;
}

/**
 * Create a private custom profile: root, first OWNER, revision 1 and receipt in
 * one transaction. The root id is a UUID v5 over actor, action, key and digest,
 * so a divergent request under one key cannot occupy the same root.
 */
export async function createProfile(
  db: Db,
  input: CreateProfileInput,
): Promise<MutationResult> {
  const content = normalizeContent(profileContentSchema.parse(input.content));
  requestKeySchema.parse(input.requestKey);
  const digest = requestDigest('create', { content });
  return createRoot(db, {
    actorId: input.actorId,
    action: 'create',
    requestKey: input.requestKey,
    digest,
    beforeInsert: async () => ({ status: 'ok', content }),
  });
}

/**
 * Shared create/clone writer. `beforeInsert` runs only for a genuinely new
 * request (no committed receipt) and may refuse (clone checks its source there).
 */
export async function createRoot(
  db: Db,
  input: {
    actorId: string;
    action: 'create' | 'clone';
    requestKey: string;
    digest: string;
    beforeInsert: (
      tx: Tx,
    ) => Promise<
      | { status: 'ok'; content: ProfileContent }
      | Exclude<MutationResult, { status: 'applied' }>
    >;
  },
): Promise<MutationResult> {
  const key = {
    actorId: input.actorId,
    profileId: null,
    action: input.action,
    requestKey: input.requestKey,
  };
  return inTransaction(() =>
    db.transaction(async (tx): Promise<MutationResult> => {
      // 1. Receipt first: a completed copy is returned even if its source is gone.
      const replay = await replayCreate(tx, key, input.digest);
      if (replay) return replay;

      // 2. A new request: the operation's own authorization and content.
      const prepared = await input.beforeInsert(tx);
      if (prepared.status !== 'ok') return prepared;
      const content = normalizeContent(prepared.content);
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) return skillRefusal;

      // 3. Root, first owner, revision 1. A same-id root already in flight
      //    means the same request committed first: read its receipt back.
      const profileId = uuidV5(
        PROFILE_ROOT_NAMESPACE,
        canonicalJson([
          input.actorId,
          input.action,
          input.requestKey,
          input.digest,
        ]),
      );
      const rootInserted = await tx
        .insert(storytellerProfile)
        .values({ id: profileId, kind: 'custom' })
        .onConflictDoNothing()
        .returning({ id: storytellerProfile.id });
      if (rootInserted.length === 0) {
        const winner = await replayCreate(tx, key, input.digest);
        if (winner) return winner;
        throw new Error('profile root exists without a matching receipt');
      }
      await tx.insert(storytellerProfileMember).values({
        profileId,
        userId: input.actorId,
        role: 'OWNER',
      });
      const revisionId = crypto.randomUUID();
      await insertRevision(tx, {
        revisionId,
        profileId,
        revision: 1,
        content,
        createdBy: input.actorId,
      });

      // 4. The unique receipt decides a race between different digests.
      const stored = await insertReceipt(tx, key, input.digest, {
        profileId,
        revisionId,
      });
      if (!stored) throw new Rollback({ status: 'operation-conflict' });
      return { status: 'applied', profileId, revisionId, replayed: false };
    }),
  ) as Promise<MutationResult>;
}

async function replayCreate(
  tx: Tx,
  key: {
    actorId: string;
    profileId: null;
    action: string;
    requestKey: string;
  },
  digest: string,
): Promise<MutationResult | undefined> {
  const receipt = await findReceipt(tx, key);
  if (!receipt) return undefined;
  if (receipt.requestDigest !== digest) return { status: 'operation-conflict' };
  // The caller must still hold the copy; a revoked caller learns nothing.
  const result = await lockRoot(tx, receipt.resultProfileId, 'share');
  const role = result ? await roleOf(tx, result.id, key.actorId) : null;
  if (!result || role === null) return { status: 'not-available' };
  return {
    status: 'applied',
    profileId: receipt.resultProfileId,
    revisionId: receipt.resultRevisionId,
    replayed: true,
  };
}

/* ---------- Save and restore ---------- */

export interface SaveProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  /** Opaque revision id the editor last saw; compared with the head. */
  expectedRevisionId: string;
  content: ProfileContent;
}

/** Append a revision after an exact-revision compare-and-swap on the head. */
export async function saveProfile(
  db: Db,
  input: SaveProfileInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const expectedRevisionId = uuidSchema.parse(input.expectedRevisionId);
  const content = normalizeContent(profileContentSchema.parse(input.content));
  const digest = requestDigest('save', {
    profileId: base.profileId,
    expectedRevisionId,
    content,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'save', digest, allow: canEdit },
    async (tx) => {
      const head = await headRevision(tx, base.profileId);
      if (!head || head.id !== expectedRevisionId)
        return head
          ? { status: 'stale-revision', headRevisionId: head.id }
          : { status: 'not-available' };
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) return skillRefusal;
      // A fully identical save returns the head without a new revision.
      if (await isIdentical(tx, head, content))
        return { status: 'ok', revisionId: head.id };
      return appendRevision(tx, head, content, input.actorId);
    },
  );
}

export interface RestoreProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  expectedRevisionId: string;
  /** The historical revision whose content is appended as a new revision. */
  sourceRevisionId: string;
}

/** Restore appends the old content as a new revision; history is never rewritten. */
export async function restoreProfile(
  db: Db,
  input: RestoreProfileInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const expectedRevisionId = uuidSchema.parse(input.expectedRevisionId);
  const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
  const digest = requestDigest('restore', {
    profileId: base.profileId,
    expectedRevisionId,
    sourceRevisionId,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'restore', digest, allow: canEdit },
    async (tx) => {
      const head = await headRevision(tx, base.profileId);
      if (!head || head.id !== expectedRevisionId)
        return head
          ? { status: 'stale-revision', headRevisionId: head.id }
          : { status: 'not-available' };
      const source = await exactRevision(tx, base.profileId, sourceRevisionId);
      if (!source) return { status: 'revision-not-found' };
      const content = normalizeContent(
        contentOf(source, await skillIdsOf(tx, source.id)),
      );
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) return skillRefusal;
      return appendRevision(tx, head, content, input.actorId);
    },
  );
}

/**
 * A captured skill set must exist and mount: the same name rule `skillSourceFor`
 * enforces, checked before any revision is written.
 */
async function skillSetRefusal(
  tx: Tx,
  ids: readonly string[],
): Promise<Refusal | undefined> {
  if (!(await allSkillVersionsExist(tx, ids)))
    return { status: 'unknown-skill' };
  if (ids.length < 2) return undefined;
  const rows = await tx
    .select({ name: skillVersion.name })
    .from(skillVersion)
    .where(inArray(skillVersion.id, [...ids]));
  return new Set(rows.map((row) => row.name)).size === rows.length
    ? undefined
    : { status: 'ambiguous-skill' };
}

function parseScope(input: { profileId: string; requestKey: string }) {
  return {
    profileId: uuidSchema.parse(input.profileId),
    requestKey: requestKeySchema.parse(input.requestKey),
  };
}

async function appendRevision(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
  actorId: string,
) {
  // Root writers alone advance the number; refuse rather than wrap.
  if (head.revision >= 2_147_483_647)
    throw new Error('profile revision counter exhausted');
  const revisionId = crypto.randomUUID();
  await insertRevision(tx, {
    revisionId,
    profileId: head.profileId,
    revision: head.revision + 1,
    content,
    createdBy: actorId,
  });
  return { status: 'ok', revisionId } as const;
}

async function isIdentical(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
): Promise<boolean> {
  const current = normalizeContent(
    contentOf(head, await skillIdsOf(tx, head.id)),
  );
  return canonicalJson(current) === canonicalJson(content);
}

/* ---------- Members and archive ---------- */

export interface SetProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
  role: MemberRole;
}

/** Owner-only. Several equal owners; the last owner cannot be demoted. */
export async function setProfileMember(
  db: Db,
  input: SetProfileMemberInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('set-member', {
    profileId: base.profileId,
    targetUserId: input.targetUserId,
    role: input.role,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'set-member', digest, allow: canManage },
    async (tx) => {
      const current = await roleOf(tx, base.profileId, input.targetUserId);
      if (
        current === 'OWNER' &&
        input.role !== 'OWNER' &&
        !(await hasOtherOwner(tx, base.profileId, input.targetUserId))
      )
        return { status: 'last-owner' };
      await tx
        .insert(storytellerProfileMember)
        .values({
          profileId: base.profileId,
          userId: input.targetUserId,
          role: input.role,
        })
        .onConflictDoUpdate({
          target: [
            storytellerProfileMember.profileId,
            storytellerProfileMember.userId,
          ],
          set: { role: input.role },
        });
      return { status: 'ok', revisionId: null };
    },
  );
}

export interface RemoveProfileMemberInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  targetUserId: string;
}

/** Owner-only. Removal deletes the current membership; the last owner stays. */
export async function removeProfileMember(
  db: Db,
  input: RemoveProfileMemberInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('remove-member', {
    profileId: base.profileId,
    targetUserId: input.targetUserId,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'remove-member', digest, allow: canManage },
    async (tx) => {
      const current = await roleOf(tx, base.profileId, input.targetUserId);
      if (
        current === 'OWNER' &&
        !(await hasOtherOwner(tx, base.profileId, input.targetUserId))
      )
        return { status: 'last-owner' };
      await tx
        .delete(storytellerProfileMember)
        .where(
          and(
            eq(storytellerProfileMember.profileId, base.profileId),
            eq(storytellerProfileMember.userId, input.targetUserId),
          ),
        );
      return { status: 'ok', revisionId: null };
    },
  );
}

async function hasOtherOwner(
  tx: Tx,
  profileId: string,
  exceptUserId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ owners: count() })
    .from(storytellerProfileMember)
    .where(
      and(
        eq(storytellerProfileMember.profileId, profileId),
        eq(storytellerProfileMember.role, 'OWNER'),
      ),
    );
  const owners = rows[0]?.owners ?? 0;
  const targetIsOwner =
    (await roleOf(tx, profileId, exceptUserId)) === 'OWNER' ? 1 : 0;
  return owners - targetIsOwner >= 1;
}

export interface SetProfileAvailabilityInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  isArchived: boolean;
}

/** Reversible owner action; revisions, members and pins are retained. */
export async function setProfileAvailability(
  db: Db,
  input: SetProfileAvailabilityInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const digest = requestDigest('availability', {
    profileId: base.profileId,
    isArchived: input.isArchived,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'availability', digest, allow: canManage },
    async (tx) => {
      await tx
        .update(storytellerProfile)
        .set({ isArchived: input.isArchived })
        .where(eq(storytellerProfile.id, base.profileId));
      return { status: 'ok', revisionId: null };
    },
  );
}

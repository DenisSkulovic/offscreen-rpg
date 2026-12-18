import type { Db, Tx } from '@offscreen/db';
import { canonicalJson } from '../canonical.js';
import {
  storytellerProfile,
  storytellerProfileMember,
} from '../db/tables/index.js';
import { accessOf, canReadHistory } from './sharing.js';
import {
  findReceipt,
  insertReceipt,
  appendRevision,
  lockRoot,
  roleOf,
} from '../db/queries.js';
import { skillSetRefusal } from './content.js';
import { inTransaction, Rollback, type MutationResult } from './results.js';
import {
  PROFILE_ROOT_NAMESPACE,
  normalizeContent,
  profileContentSchema,
  requestDigest,
  requestKeySchema,
  uuidV5,
  type ProfileContent,
} from './schemas.js';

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
    beforeInsert: () => Promise.resolve({ status: 'ok', content }),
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
      if (replay) {
        return replay;
      }

      // 2. A new request: the operation's own authorization and content.
      const prepared = await input.beforeInsert(tx);
      if (prepared.status !== 'ok') {
        return prepared;
      }
      const content = normalizeContent(prepared.content);
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) {
        return { status: skillRefusal };
      }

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
        if (winner) {
          return winner;
        }
        throw new Error('profile root exists without a matching receipt');
      }
      await tx.insert(storytellerProfileMember).values({
        profileId,
        userId: input.actorId,
        role: 'OWNER',
      });
      const revisionId = await appendRevision(tx, {
        profileId,
        head: undefined,
        content,
        createdBy: input.actorId,
      });

      // 4. The unique receipt decides a race between different digests.
      const stored = await insertReceipt(tx, key, input.digest, {
        profileId,
        revisionId,
      });
      if (!stored) {
        throw new Rollback({ status: 'operation-conflict' });
      }
      return { status: 'applied', profileId, revisionId, replayed: false };
    }),
  );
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
  if (!receipt) {
    return undefined;
  }
  // The receipt is not a continuing grant: the caller must still be a named
  // member entitled to the result's history before learning anything from it.
  const result = await lockRoot(tx, receipt.resultProfileId, 'share');
  const role = result ? await roleOf(tx, result.id, key.actorId) : null;
  if (!result || !canReadHistory(accessOf(result, role))) {
    return { status: 'not-available' };
  }
  if (receipt.requestDigest !== digest) {
    return { status: 'operation-conflict' };
  }
  return {
    status: 'applied',
    profileId: receipt.resultProfileId,
    revisionId: receipt.resultRevisionId,
    replayed: true,
  };
}

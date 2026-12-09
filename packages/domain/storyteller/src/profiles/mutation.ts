import type { Db, Tx } from '@offscreen/db';
import { inArray } from 'drizzle-orm';
import { skillVersion } from '../db/tables.js';
import type { ProfileAccess } from '../sharing.js';
import {
  accessOf,
  allSkillVersionsExist,
  findReceipt,
  insertReceipt,
  lockRoot,
  roleOf,
  type ProfileRoot,
} from './queries.js';
import {
  inTransaction,
  Rollback,
  type MutationResult,
  type Refusal,
} from './results.js';
import { requestKeySchema, uuidSchema } from './schemas.js';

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
export async function mutateExisting(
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
      if (!root) {
        return { status: 'not-available' };
      }

      // 2. Current authority, before any receipt content is revealed.
      const role = await roleOf(tx, input.profileId, input.actorId);
      if (!input.allow(accessOf(root, role))) {
        return { status: 'not-available' };
      }

      // 3. A lost acknowledgement retried by a still-authorized caller succeeds.
      const key = {
        actorId: input.actorId,
        profileId: input.profileId,
        action: input.action,
        requestKey: input.requestKey,
      };
      const receipt = await findReceipt(tx, key);
      if (receipt) {
        if (receipt.requestDigest !== input.digest) {
          return { status: 'operation-conflict' };
        }
        return {
          status: 'applied',
          profileId: receipt.resultProfileId,
          revisionId: receipt.resultRevisionId,
          replayed: true,
        };
      }

      // 4. The operation's own check and writes.
      const outcome = await apply(tx, root);
      if (outcome.status !== 'ok') {
        return outcome;
      }

      // 5. Receipt with the writes; the root lock makes a loser impossible.
      const stored = await insertReceipt(tx, key, input.digest, {
        profileId: input.profileId,
        revisionId: outcome.revisionId,
      });
      if (!stored) {
        throw new Rollback({ status: 'operation-conflict' });
      }
      return {
        status: 'applied',
        profileId: input.profileId,
        revisionId: outcome.revisionId,
        replayed: false,
      };
    }),
  ) as Promise<MutationResult>;
}

/**
 * A captured skill set must exist and mount: the same name rule `skillSourceFor`
 * enforces, checked before any revision is written.
 */
export async function skillSetRefusal(
  tx: Tx,
  ids: readonly string[],
): Promise<Refusal | undefined> {
  if (!(await allSkillVersionsExist(tx, ids))) {
    return { status: 'unknown-skill' };
  }
  if (ids.length < 2) {
    return undefined;
  }
  const rows = await tx
    .select({ name: skillVersion.name })
    .from(skillVersion)
    .where(inArray(skillVersion.id, [...ids]));
  return new Set(rows.map((row) => row.name)).size === rows.length
    ? undefined
    : { status: 'ambiguous-skill' };
}

/** The identifiers every mutation of an existing profile validates first. */
export function parseScope(input: { profileId: string; requestKey: string }) {
  return {
    profileId: uuidSchema.parse(input.profileId),
    requestKey: requestKeySchema.parse(input.requestKey),
  };
}

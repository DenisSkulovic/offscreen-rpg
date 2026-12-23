import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storytellerProfile } from '../db/tables/index.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { builtinRootId } from './digest.js';
import {
  transactionFailure,
  type TransactionFailure,
} from './transaction-outcome.js';

const profiles = new ProfileRepository();

export type SetBuiltinAvailabilityResult =
  /** `changed` is false when the root was already in the requested state. */
  | { status: 'ok'; profileId: string; archived: boolean; changed: boolean }
  | { status: 'refused'; code: 'not-found' | 'integrity' }
  /** Definitively unchanged. */
  | { status: 'not-changed'; failure: TransactionFailure }
  /** COMMIT may have succeeded; read the state rather than repeating the change. */
  | { status: 'unknown'; failure: TransactionFailure };

/**
 * Archive or restore a built-in root without touching revisions or releases.
 * The caller's database credential is the authority; this records no actor.
 */
export async function setBuiltinAvailability(
  db: Db,
  key: string,
  archived: boolean,
): Promise<SetBuiltinAvailabilityResult> {
  let completed = false;
  try {
    return await db.transaction(async (tx) => {
      const result = await changeAvailability(tx, key, archived);
      completed = true;
      return result;
    });
  } catch (error) {
    const { settled, failure } = transactionFailure(error, completed);
    return settled
      ? { status: 'not-changed', failure }
      : { status: 'unknown', failure };
  }
}

async function changeAvailability(
  tx: Tx,
  key: string,
  archived: boolean,
): Promise<SetBuiltinAvailabilityResult> {
  const profileId = builtinRootId(key);
  const root = await profiles.lock(tx, profileId, 'update');
  if (!root) {
    return { status: 'refused', code: 'not-found' };
  }
  if (
    root.kind !== 'builtin' ||
    root.builtinKey !== key ||
    root.id !== profileId
  ) {
    return { status: 'refused', code: 'integrity' };
  }
  if (root.isArchived === archived) {
    return { status: 'ok', profileId, archived, changed: false };
  }
  await tx
    .update(storytellerProfile)
    .set({ isArchived: archived })
    .where(
      and(
        eq(storytellerProfile.id, profileId),
        eq(storytellerProfile.kind, 'builtin'),
      ),
    );
  return { status: 'ok', profileId, archived, changed: true };
}

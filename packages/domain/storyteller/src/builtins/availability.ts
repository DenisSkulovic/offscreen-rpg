import { and, eq } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { storytellerProfile } from '../db/tables.js';
import { lockRoot } from '../profiles/queries.js';
import { builtinRootId } from './digest.js';

export type SetBuiltinAvailabilityResult =
  | { status: 'ok'; profileId: string; archived: boolean }
  | { status: 'refused'; code: 'not-found' | 'integrity' };

/** Archive or restore a built-in root without touching revisions or releases. */
export async function setBuiltinAvailability(
  db: Db,
  _operator: string,
  key: string,
  archived: boolean,
): Promise<SetBuiltinAvailabilityResult> {
  const profileId = builtinRootId(key);
  return db.transaction(async (tx) => {
    const root = await lockRoot(tx, profileId, 'update');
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
      return { status: 'ok', profileId, archived };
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
    return { status: 'ok', profileId, archived };
  });
}

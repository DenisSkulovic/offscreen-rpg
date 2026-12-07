import { and, eq } from 'drizzle-orm';
import {
  storytellerBuiltinRelease,
  storytellerProfile,
} from '../db/tables.js';
import type { Executor } from '../db/types.js';

export interface BuiltinReleasePin {
  profileId: string;
  revisionId: string;
}

/** Exact built-in release lookup; archive state is ignored. */
export async function resolveBuiltinRelease(
  executor: Executor,
  input: { key: string; sourceSequence: number; digest: string },
): Promise<BuiltinReleasePin | undefined> {
  const [row] = await executor
    .select({
      profileId: storytellerBuiltinRelease.profileId,
      revisionId: storytellerBuiltinRelease.revisionId,
      manifestDigest: storytellerBuiltinRelease.manifestDigest,
    })
    .from(storytellerBuiltinRelease)
    .innerJoin(
      storytellerProfile,
      eq(storytellerBuiltinRelease.profileId, storytellerProfile.id),
    )
    .where(
      and(
        eq(storytellerProfile.builtinKey, input.key),
        eq(storytellerBuiltinRelease.sourceSequence, input.sourceSequence),
      ),
    );
  if (!row || row.manifestDigest !== input.digest) return undefined;
  return { profileId: row.profileId, revisionId: row.revisionId };
}
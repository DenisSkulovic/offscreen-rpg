import { and, eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  storytellerBuiltinRelease,
  storytellerProfile,
} from '../db/tables/index.js';

export interface BuiltinReleasePin {
  profileId: string;
  revisionId: string;
}

/** The release recorded for a built-in key and sequence, whatever its digest or archive state. */
export async function readRelease(
  executor: Executor,
  key: string,
  sourceSequence: number,
): Promise<
  { profileId: string; revisionId: string; manifestDigest: string } | undefined
> {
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
        eq(storytellerProfile.builtinKey, key),
        eq(storytellerBuiltinRelease.sourceSequence, sourceSequence),
      ),
    );
  return row;
}

/** Exact built-in release lookup; archive state is ignored. */
export async function resolveBuiltinRelease(
  executor: Executor,
  input: { key: string; sourceSequence: number; digest: string },
): Promise<BuiltinReleasePin | undefined> {
  const row = await readRelease(executor, input.key, input.sourceSequence);
  return row?.manifestDigest === input.digest
    ? { profileId: row.profileId, revisionId: row.revisionId }
    : undefined;
}

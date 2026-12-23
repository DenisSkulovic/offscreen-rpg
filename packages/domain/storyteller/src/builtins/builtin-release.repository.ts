import { and, eq, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  storytellerBuiltinRelease,
  storytellerProfile,
} from '../db/tables/index.js';

/** The recorded releases of the built-ins; immutable once written. */
export class BuiltinReleaseRepository {
  /** By built-in key and sequence, whatever its digest or archive state. */
  async findByKey(
    executor: Executor,
    key: string,
    sourceSequence: number,
  ): Promise<
    | { profileId: string; revisionId: string; manifestDigest: string }
    | undefined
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

  async findBySequence(tx: Tx, profileId: string, sourceSequence: number) {
    const [row] = await tx
      .select()
      .from(storytellerBuiltinRelease)
      .where(
        and(
          eq(storytellerBuiltinRelease.profileId, profileId),
          eq(storytellerBuiltinRelease.sourceSequence, sourceSequence),
        ),
      );
    return row;
  }

  /** Zero when the profile has no release. */
  async findHighestSequence(tx: Tx, profileId: string): Promise<number> {
    const [row] = await tx
      .select({
        max: sql<number>`coalesce(max(${storytellerBuiltinRelease.sourceSequence}), 0)`,
      })
      .from(storytellerBuiltinRelease)
      .where(eq(storytellerBuiltinRelease.profileId, profileId));
    return row?.max ?? 0;
  }

  async insert(
    tx: Tx,
    row: typeof storytellerBuiltinRelease.$inferInsert,
  ): Promise<void> {
    await tx.insert(storytellerBuiltinRelease).values(row);
  }
}

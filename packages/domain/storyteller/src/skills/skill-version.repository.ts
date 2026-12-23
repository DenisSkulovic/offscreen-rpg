import { eq, inArray, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { skillVersion } from '../db/tables/index.js';

/** Immutable skill versions, numbered per name. */
export class SkillVersionRepository {
  /** Serializes version numbering of one name until the transaction ends. */
  async lockName(tx: Tx, name: string): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'skill_version:' + name}, 0))`,
    );
  }

  async findByDigest(tx: Tx, digest: string) {
    const [row] = await tx
      .select()
      .from(skillVersion)
      .where(eq(skillVersion.digest, digest));
    return row;
  }

  /** Zero when the name has no version. */
  async findHighestVersion(tx: Tx, name: string): Promise<number> {
    const [row] = await tx
      .select({
        version: sql<number>`coalesce(max(${skillVersion.version}), 0)`,
      })
      .from(skillVersion)
      .where(eq(skillVersion.name, name));
    return row?.version ?? 0;
  }

  async insert(tx: Tx, row: typeof skillVersion.$inferInsert): Promise<void> {
    await tx.insert(skillVersion).values(row);
  }

  async listByIds(ex: Executor, ids: string[]) {
    return ids.length === 0
      ? []
      : ex.select().from(skillVersion).where(inArray(skillVersion.id, ids));
  }
}

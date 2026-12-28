import { eq, inArray, sql } from 'drizzle-orm';
import type { StorageBlobEntry } from '@mastra/core/storage';
import type { Executor, Tx } from '@offscreen/db';
import { skillBlob, skillVersion } from '../db/tables/index.js';

type BlobRow = typeof skillBlob.$inferSelect;

/**
 * The `skill_version` and `skill_blob` tables. Versions are immutable and
 * numbered per name. Blobs are immutable and shared between versions, so there
 * is no deletion path, and the first stored copy of a hash is kept.
 */
export class SkillRepository {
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

  /** The names of the stored versions among `ids`; no read for none. */
  async listNames(tx: Tx, ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await tx
      .select({ name: skillVersion.name })
      .from(skillVersion)
      .where(inArray(skillVersion.id, [...ids]));
    return rows.map((row) => row.name);
  }

  async insertVersion(
    tx: Tx,
    row: typeof skillVersion.$inferInsert,
  ): Promise<void> {
    await tx.insert(skillVersion).values(row);
  }

  async listByIds(ex: Executor, ids: string[]) {
    return ids.length === 0
      ? []
      : ex.select().from(skillVersion).where(inArray(skillVersion.id, ids));
  }

  async insertBlobs(ex: Executor, entries: StorageBlobEntry[]): Promise<void> {
    if (entries.length === 0) {
      return;
    }
    await ex
      .insert(skillBlob)
      .values(entries.map((entry) => this.buildRow(entry)))
      .onConflictDoNothing();
  }

  async findBlobs(
    ex: Executor,
    hashes: string[],
  ): Promise<Map<string, StorageBlobEntry>> {
    if (hashes.length === 0) {
      return new Map();
    }
    const rows = await ex
      .select()
      .from(skillBlob)
      .where(inArray(skillBlob.hash, hashes));
    return new Map(rows.map((row) => [row.hash, this.readEntry(row)]));
  }

  private buildRow(entry: StorageBlobEntry) {
    return {
      hash: entry.hash,
      content: entry.content,
      size: entry.size,
      mimeType: entry.mimeType ?? null,
      createdAt: entry.createdAt.toISOString(),
    };
  }

  private readEntry(row: BlobRow): StorageBlobEntry {
    return {
      hash: row.hash,
      content: row.content,
      size: row.size,
      ...(row.mimeType === null ? {} : { mimeType: row.mimeType }),
      createdAt: new Date(row.createdAt),
    };
  }
}

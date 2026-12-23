import { inArray } from 'drizzle-orm';
import type { StorageBlobEntry } from '@mastra/core/storage';
import type { Executor } from '@offscreen/db';
import { skillBlob } from '../db/tables/index.js';

type BlobRow = typeof skillBlob.$inferSelect;

const toEntry = (row: BlobRow): StorageBlobEntry => ({
  hash: row.hash,
  content: row.content,
  size: row.size,
  ...(row.mimeType === null ? {} : { mimeType: row.mimeType }),
  createdAt: new Date(row.createdAt),
});

const toRow = (entry: StorageBlobEntry) => ({
  hash: entry.hash,
  content: entry.content,
  size: entry.size,
  mimeType: entry.mimeType ?? null,
  createdAt: entry.createdAt.toISOString(),
});

/**
 * The `skill_blob` table. Blobs are immutable and shared between versions, so
 * there is no deletion path, and the first stored copy of a hash is kept.
 */
export class SkillBlobRepository {
  async insert(ex: Executor, entries: StorageBlobEntry[]): Promise<void> {
    if (entries.length === 0) {
      return;
    }
    await ex.insert(skillBlob).values(entries.map(toRow)).onConflictDoNothing();
  }

  async find(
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
    return new Map(rows.map((row) => [row.hash, toEntry(row)]));
  }
}

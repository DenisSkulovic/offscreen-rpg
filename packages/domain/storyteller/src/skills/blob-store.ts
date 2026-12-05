import { inArray, eq } from 'drizzle-orm';
import { BlobStore } from '@mastra/core/storage';
import type { StorageBlobEntry } from '@mastra/core/storage';
import { skillBlob } from '../db/tables.js';
import type { Executor } from '../db/types.js';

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
 * Mastra's content-addressed `BlobStore` on the `skill_blob` table. Blobs are
 * immutable and shared between versions, so there is no deletion path: `put`
 * keeps the first stored copy of a hash, and `delete` / `dangerouslyClearAll`
 * refuse. Pass a transaction as the executor to store blobs with their version.
 */
export class PostgresBlobStore extends BlobStore {
  constructor(private readonly db: Executor) {
    super();
  }

  /** The table belongs to the migration stream; nothing to create here. */
  async init(): Promise<void> {}

  async put(entry: StorageBlobEntry): Promise<void> {
    await this.putMany([entry]);
  }

  async putMany(entries: StorageBlobEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.db
      .insert(skillBlob)
      .values(entries.map(toRow))
      .onConflictDoNothing();
  }

  async get(hash: string): Promise<StorageBlobEntry | null> {
    const [row] = await this.db
      .select()
      .from(skillBlob)
      .where(eq(skillBlob.hash, hash));
    return row ? toEntry(row) : null;
  }

  async has(hash: string): Promise<boolean> {
    return (await this.get(hash)) !== null;
  }

  async getMany(hashes: string[]): Promise<Map<string, StorageBlobEntry>> {
    if (hashes.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(skillBlob)
      .where(inArray(skillBlob.hash, hashes));
    return new Map(rows.map((row) => [row.hash, toEntry(row)]));
  }

  async delete(): Promise<boolean> {
    throw new Error('skill blobs are immutable and are never deleted');
  }

  async dangerouslyClearAll(): Promise<void> {
    throw new Error('skill blobs are immutable and are never cleared');
  }
}

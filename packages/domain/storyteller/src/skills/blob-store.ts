import { createHash } from 'node:crypto';
import { inArray, eq } from 'drizzle-orm';
import { BlobStore } from '@mastra/core/storage';
import type { SkillVersionTree, StorageBlobEntry } from '@mastra/core/storage';
import type { Executor } from '@offscreen/db';
import { canonicalDigest } from '../canonical.js';
import { skillBlob } from '../db/tables/index.js';

type BlobRow = typeof skillBlob.$inferSelect;

const toEntry = (row: BlobRow): StorageBlobEntry => ({
  hash: row.hash,
  content: row.content,
  size: row.size,
  ...(row.mimeType === null ? {} : { mimeType: row.mimeType }),
  createdAt: new Date(row.createdAt),
});

interface SkillBlobReader {
  getMany(hashes: string[]): Promise<Map<string, StorageBlobEntry>>;
}

/**
 * Confirms a tree has `expectedDigest` and every entry's blob is present with
 * the entry's hash and UTF-8 byte length.
 */
export async function verifySkillTreeBlobs(
  store: SkillBlobReader,
  storedTree: SkillVersionTree,
  expectedDigest: string,
): Promise<boolean> {
  if (canonicalDigest(storedTree) !== expectedDigest) {
    return false;
  }
  const hashes = [
    ...new Set(
      Object.values(storedTree.entries).map((entry) => entry.blobHash),
    ),
  ];
  if (hashes.length === 0) {
    return true;
  }
  const blobs = await store.getMany(hashes);
  for (const entry of Object.values(storedTree.entries)) {
    const blob = blobs.get(entry.blobHash);
    if (
      blob?.hash !== entry.blobHash ||
      blob.size !== entry.size ||
      Buffer.byteLength(blob.content, 'utf8') !== entry.size
    ) {
      return false;
    }
    const actual = createHash('sha256')
      .update(blob.content, 'utf8')
      .digest('hex');
    if (actual !== entry.blobHash) {
      return false;
    }
  }
  return true;
}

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
  init(): Promise<void> {
    return Promise.resolve();
  }

  async put(entry: StorageBlobEntry): Promise<void> {
    await this.putMany([entry]);
  }

  async putMany(entries: StorageBlobEntry[]): Promise<void> {
    if (entries.length === 0) {
      return;
    }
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
    if (hashes.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .select()
      .from(skillBlob)
      .where(inArray(skillBlob.hash, hashes));
    return new Map(rows.map((row) => [row.hash, toEntry(row)]));
  }

  delete(): Promise<boolean> {
    return Promise.reject(
      new Error('skill blobs are immutable and are never deleted'),
    );
  }

  dangerouslyClearAll(): Promise<void> {
    return Promise.reject(
      new Error('skill blobs are immutable and are never cleared'),
    );
  }
}

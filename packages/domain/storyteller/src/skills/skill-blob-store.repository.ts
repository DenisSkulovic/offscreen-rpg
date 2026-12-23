import { BlobStore } from '@mastra/core/storage';
import type { StorageBlobEntry } from '@mastra/core/storage';
import type { Executor } from '@offscreen/db';
import type { SkillBlobRepository } from './skill-blob.repository.js';

/**
 * Mastra's content-addressed `BlobStore` on the `skill_blob` table, over one
 * caller's client. `delete` and `dangerouslyClearAll` refuse.
 */
export class PostgresBlobStore extends BlobStore {
  constructor(
    private readonly db: Executor,
    private readonly blobs: SkillBlobRepository,
  ) {
    super();
  }

  /** The table belongs to the migration stream; nothing to create here. */
  init(): Promise<void> {
    return Promise.resolve();
  }

  put(entry: StorageBlobEntry): Promise<void> {
    return this.putMany([entry]);
  }

  putMany(entries: StorageBlobEntry[]): Promise<void> {
    return this.blobs.insert(this.db, entries);
  }

  async get(hash: string): Promise<StorageBlobEntry | null> {
    return (await this.getMany([hash])).get(hash) ?? null;
  }

  async has(hash: string): Promise<boolean> {
    return (await this.get(hash)) !== null;
  }

  getMany(hashes: string[]): Promise<Map<string, StorageBlobEntry>> {
    return this.blobs.find(this.db, hashes);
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

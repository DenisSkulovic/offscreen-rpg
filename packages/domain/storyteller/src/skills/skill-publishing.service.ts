import { TransactionRollbackError } from 'drizzle-orm';
import type { SkillVersionTree } from '@mastra/core/storage';
import type { SkillSource } from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import type { SkillBlobRepository } from './skill-blob.repository.js';
import type { SkillPreparationService } from './skill-preparation.service.js';
import {
  hasTreeDigest,
  isPreparedSkillIntact,
  listBlobHashes,
  matchesTreeBlobs,
} from './skill-tree.rules.js';
import { skillTreeSchema } from './skill-tree.schema.js';
import type { SkillVersionRepository } from './skill-version.repository.js';
import type { PreparedSkill, PublishResult } from './skill.types.js';

const toPublished = (
  row: { id: string; name: string; version: number; digest: string },
  created: boolean,
): PublishResult => ({
  status: 'published',
  skillVersionId: row.id,
  name: row.name,
  version: row.version,
  digest: row.digest,
  created,
});

/**
 * Publishes one skill version: blobs and version in one transaction. The digest
 * is the identity, so republishing identical content returns the existing
 * version. A version is recorded only when the prepared tree has its claimed
 * digest and the stored blobs, including any reused from earlier versions, are
 * exactly its bytes; stored blobs are never rewritten.
 */
export class SkillPublishingService {
  constructor(
    private readonly db: Db,
    private readonly preparation: Pick<SkillPreparationService, 'prepare'>,
    private readonly versions: SkillVersionRepository,
    private readonly blobs: Pick<SkillBlobRepository, 'insert' | 'find'>,
  ) {}

  async publish(source: SkillSource, path: string): Promise<PublishResult> {
    const prepared = await this.preparation.prepare(source, path);
    if (prepared.status === 'refused') {
      return prepared;
    }
    return this.persist(prepared.skill);
  }

  async persist(skill: PreparedSkill): Promise<PublishResult> {
    if (!isPreparedSkillIntact(skill)) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    // A refusal after blobs were inserted rolls them back with the transaction.
    const outcome = { refused: false };
    try {
      return await this.db.transaction(async (tx) => {
        const result = await this.recordVersion(tx, skill);
        if (result.status === 'refused') {
          outcome.refused = true;
          tx.rollback();
        }
        return result;
      });
    } catch (error) {
      if (outcome.refused && error instanceof TransactionRollbackError) {
        return { status: 'refused', code: 'integrity-mismatch' };
      }
      throw error;
    }
  }

  private async recordVersion(
    tx: Tx,
    skill: PreparedSkill,
  ): Promise<PublishResult> {
    await this.versions.lockName(tx, skill.name);
    const existing = await this.versions.findByDigest(tx, skill.digest);
    if (!existing) {
      await this.blobs.insert(tx, skill.blobs);
    }
    // Inserting keeps any stored copy of a hash, so the stored bytes are what is checked.
    const tree = existing ? skillTreeSchema.parse(existing.tree) : skill.tree;
    if (!(await this.verifyStored(tx, tree, skill.digest))) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    return existing
      ? toPublished(existing, false)
      : this.appendVersion(tx, skill);
  }

  private async verifyStored(
    tx: Tx,
    tree: SkillVersionTree,
    digest: string,
  ): Promise<boolean> {
    return (
      hasTreeDigest(tree, digest) &&
      matchesTreeBlobs(tree, await this.blobs.find(tx, listBlobHashes(tree)))
    );
  }

  private async appendVersion(
    tx: Tx,
    skill: PreparedSkill,
  ): Promise<PublishResult> {
    const row = {
      id: crypto.randomUUID(),
      name: skill.name,
      version: (await this.versions.findHighestVersion(tx, skill.name)) + 1,
      digest: skill.digest,
      tree: skill.tree,
    };
    await this.versions.insert(tx, row);
    return toPublished(row, true);
  }
}

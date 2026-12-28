import { TransactionRollbackError } from 'drizzle-orm';
import type { SkillVersionTree } from '@mastra/core/storage';
import type { SkillSource } from '@mastra/core/workspace';
import {
  collectSkillForPublish,
  CompositeVersionedSkillSource,
} from '@mastra/core/workspace';
import type { Db, Executor, Tx } from '@offscreen/db';
import { PostgresBlobStore } from './skill-blob-store.repository.js';
import { findFileSetRefusal, readFrontmatter } from './skill-profile.rules.js';
import {
  digestTree,
  hasTreeDigest,
  isPreparedSkillIntact,
  listBlobHashes,
  matchesTreeBlobs,
} from './skill-tree.rules.js';
import { skillTreeSchema } from './skill-tree.schema.js';
import type { SkillRepository } from './skill.repository.js';
import type {
  PreparedSkill,
  PrepareResult,
  PublishResult,
} from './skill.types.js';

/**
 * What a valid skill is, and its versions: prepared, recorded, opened and named.
 * A version is published with its blobs in one transaction. The digest is the identity, so republishing identical content
 * returns the existing version. A version is recorded only when the prepared
 * tree has its claimed digest and the stored blobs, including any reused from
 * earlier versions, are exactly its bytes; stored blobs are never rewritten.
 */
export class SkillService {
  constructor(private readonly skills: SkillRepository) {}

  async publish(
    db: Db,
    source: SkillSource,
    path: string,
  ): Promise<PublishResult> {
    const prepared = await this.prepare(source, path);
    if (prepared.status === 'refused') {
      return prepared;
    }
    return this.persist(db, prepared.skill);
  }

  /**
   * Prepares a skill from its files: no database, no clock in the identity.
   * Collect with Mastra, then run the strict profile once, before anything is
   * stored: frontmatter first, then the file set. Mastra hashes the bytes it
   * returns; persistence verifies them again before storing.
   */
  async prepare(source: SkillSource, path: string): Promise<PrepareResult> {
    let collected;
    try {
      collected = await collectSkillForPublish(source, path);
    } catch (error) {
      const missing =
        error instanceof Error && error.message.includes('SKILL.md not found');
      return {
        status: 'refused',
        code: missing ? 'missing-skill-md' : 'unreadable-skill',
      };
    }
    const { tree, blobs, snapshot } = collected;
    const front = readFrontmatter(snapshot);
    if ('code' in front) {
      return { status: 'refused', ...front };
    }
    const fileSet = findFileSetRefusal(tree);
    if (fileSet) {
      return { status: 'refused', ...fileSet };
    }
    // Identity is the canonical tree; absent optional fields are dropped.
    const digest = digestTree(tree);
    return {
      status: 'prepared',
      skill: { name: front.name, digest, tree, blobs },
    };
  }

  async persist(db: Db, skill: PreparedSkill): Promise<PublishResult> {
    if (!isPreparedSkillIntact(skill)) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    // A refusal after blobs were inserted rolls them back with the transaction.
    const outcome = { refused: false };
    try {
      return await db.transaction(async (tx) => {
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

  /**
   * A skill source over exactly these versions and nothing else. Each version is
   * mounted under its skill name. A missing id, or two versions with one name,
   * is an integrity failure, never a silent subset.
   */
  async openSkills(
    db: Executor,
    skillVersionIds: readonly string[],
  ): Promise<CompositeVersionedSkillSource> {
    const wanted = [...new Set(skillVersionIds)];
    const rows = await this.skills.listByIds(db, wanted);
    if (rows.length !== wanted.length) {
      throw new Error('skill version missing');
    }
    const names = new Set(rows.map((row) => row.name));
    if (names.size !== rows.length) {
      throw new Error('two skill versions share one skill name');
    }
    const entries = rows
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .map((row) => ({
        dirName: row.name,
        tree: skillTreeSchema.parse(row.tree),
        versionCreatedAt: new Date(row.createdAt),
      }));
    return new CompositeVersionedSkillSource(
      entries,
      new PostgresBlobStore(db, this.skills),
    );
  }

  /** The skill name of each stored version among `ids`. */
  async listNames(tx: Tx, ids: readonly string[]): Promise<string[]> {
    return this.skills.listNames(tx, ids);
  }

  private async recordVersion(
    tx: Tx,
    skill: PreparedSkill,
  ): Promise<PublishResult> {
    await this.skills.lockName(tx, skill.name);
    const existing = await this.skills.findByDigest(tx, skill.digest);
    if (!existing) {
      await this.skills.insertBlobs(tx, skill.blobs);
    }
    // Inserting keeps any stored copy of a hash, so the stored bytes are what is checked.
    const tree = existing ? skillTreeSchema.parse(existing.tree) : skill.tree;
    if (!(await this.verifyStored(tx, tree, skill.digest))) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    return existing
      ? this.describePublished(existing, false)
      : this.appendVersion(tx, skill);
  }

  private async verifyStored(
    tx: Tx,
    tree: SkillVersionTree,
    digest: string,
  ): Promise<boolean> {
    return (
      hasTreeDigest(tree, digest) &&
      matchesTreeBlobs(
        tree,
        await this.skills.findBlobs(tx, listBlobHashes(tree)),
      )
    );
  }

  private async appendVersion(
    tx: Tx,
    skill: PreparedSkill,
  ): Promise<PublishResult> {
    const row = {
      id: crypto.randomUUID(),
      name: skill.name,
      version: (await this.skills.findHighestVersion(tx, skill.name)) + 1,
      digest: skill.digest,
      tree: skill.tree,
    };
    await this.skills.insertVersion(tx, row);
    return this.describePublished(row, true);
  }

  private describePublished(
    row: { id: string; name: string; version: number; digest: string },
    created: boolean,
  ): PublishResult {
    return {
      status: 'published',
      skillVersionId: row.id,
      name: row.name,
      version: row.version,
      digest: row.digest,
      created,
    };
  }
}

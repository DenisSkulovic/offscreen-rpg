import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import type { Executor } from '@offscreen/db';
import { PostgresBlobStore } from './skill-blob-store.repository.js';
import type { SkillBlobRepository } from './skill-blob.repository.js';
import { skillTreeSchema } from './skill-tree.schema.js';
import type { SkillVersionRepository } from './skill-version.repository.js';

/** Opens the skills of a captured profile revision, on the caller's own client. */
export class SkillSourceService {
  constructor(
    private readonly versions: Pick<SkillVersionRepository, 'listByIds'>,
    private readonly blobs: SkillBlobRepository,
  ) {}

  /**
   * A skill source over exactly these versions and nothing else (PD-7). Each
   * version is mounted under its skill name. A missing id, or two versions with
   * one name, is an integrity failure, never a silent subset.
   */
  async open(
    db: Executor,
    skillVersionIds: readonly string[],
  ): Promise<CompositeVersionedSkillSource> {
    const wanted = [...new Set(skillVersionIds)];
    const rows = await this.versions.listByIds(db, wanted);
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
      new PostgresBlobStore(db, this.blobs),
    );
  }
}

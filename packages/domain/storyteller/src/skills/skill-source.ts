import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { SkillVersionTree } from '@mastra/core/storage';
import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import type { Executor } from '@offscreen/db';
import { skillVersion } from '../db/tables/index.js';
import { PostgresBlobStore } from './blob-store.js';

/** The stored tree of a skill version, checked as it is read. */
export const parseSkillTree = (stored: unknown): SkillVersionTree =>
  treeSchema.parse(stored);

const treeSchema = z.object({
  entries: z.record(
    z.string(),
    z.object({
      blobHash: z.string(),
      size: z.number(),
      mimeType: z.string().exactOptional(),
      encoding: z.enum(['utf-8', 'base64']).exactOptional(),
    }),
  ),
});

/**
 * A skill source over exactly these versions and nothing else (PD-7): a mission
 * reads the skills of its captured profile revision. Each version is mounted
 * under its skill name. A missing id, or two versions with one name, is an
 * integrity failure, never a silent subset.
 */
export async function skillSourceFor(
  db: Executor,
  skillVersionIds: readonly string[],
): Promise<CompositeVersionedSkillSource> {
  const wanted = [...new Set(skillVersionIds)];
  const rows =
    wanted.length === 0
      ? []
      : await db
          .select()
          .from(skillVersion)
          .where(inArray(skillVersion.id, wanted));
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
      tree: parseSkillTree(row.tree),
      versionCreatedAt: new Date(row.createdAt),
    }));
  return new CompositeVersionedSkillSource(entries, new PostgresBlobStore(db));
}

import type { SkillSource } from '@mastra/core/workspace';
import { collectSkillForPublish } from '@mastra/core/workspace';
import { canonicalDigest } from '../canonical.rules.js';
import { findFileSetRefusal, readFrontmatter } from './skill-profile.rules.js';
import type { PrepareResult } from './skill.types.js';

/** Prepares a skill from its files: no database, no clock in the identity. */
export class SkillPreparationService {
  /**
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
    const digest = canonicalDigest(tree);
    return {
      status: 'prepared',
      skill: { name: front.name, digest, tree, blobs },
    };
  }
}

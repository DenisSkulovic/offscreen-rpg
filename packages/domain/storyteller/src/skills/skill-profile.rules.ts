import type { SkillVersionTree } from '@mastra/core/storage';
import type { SkillFileRefusal } from './skill.types.js';

/**
 * Strict publication profile (rules carried from the Agents SKILL.md profile):
 * a skill is inert text. Only `SKILL.md` plus `references/` and `assets/`
 * documents; no scripts, no binary files, bounded sizes.
 */
export const SKILL_LIMITS = Object.freeze({
  files: 32,
  bundleBytes: 256 * 1024,
  skillMdBytes: 64 * 1024,
  resourceBytes: 32 * 1024,
  pathChars: 256,
  pathSegments: 4,
  nameChars: 64,
  descriptionChars: 1024,
});

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEGMENT = /^[a-z0-9][a-z0-9._-]*$/;
const RESERVED_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const ALLOWED_EXTENSION = /\.(?:md|txt|json)$/;
const RESOURCE_ROOTS: ReadonlySet<string> = new Set(['references', 'assets']);

function validPath(path: string): boolean {
  if (
    path.length === 0 ||
    path.length > SKILL_LIMITS.pathChars ||
    !/^[\x21-\x7e]+$/.test(path)
  ) {
    return false;
  }
  const segments = path.split('/');
  if (segments.length > SKILL_LIMITS.pathSegments) {
    return false;
  }
  if (path === 'SKILL.md') {
    return true;
  }
  if (segments.length < 2 || !RESOURCE_ROOTS.has(segments[0] ?? '')) {
    return false;
  }
  return segments.every(
    (segment) =>
      SEGMENT.test(segment) &&
      !segment.endsWith('.') &&
      !RESERVED_DEVICE.test(segment.split('.')[0] ?? ''),
  );
}

/**
 * The strict profile's file-set rules over the collected manifest: file count,
 * path shape, allowed text types and per-file and total sizes. The first
 * offending entry, in manifest order, decides the refusal.
 */
export function findFileSetRefusal(
  tree: SkillVersionTree,
): SkillFileRefusal | undefined {
  const entries = Object.entries(tree.entries);
  if (entries.length > SKILL_LIMITS.files) {
    return { code: 'too-many-files' };
  }
  let total = 0;
  for (const [file, entry] of entries) {
    if (!validPath(file)) {
      return { code: 'invalid-path', path: file };
    }
    if (file !== 'SKILL.md' && !ALLOWED_EXTENSION.test(file)) {
      return { code: 'script-or-unsupported-file', path: file };
    }
    if (entry.encoding === 'base64') {
      return { code: 'binary-file', path: file };
    }
    const limit =
      file === 'SKILL.md'
        ? SKILL_LIMITS.skillMdBytes
        : SKILL_LIMITS.resourceBytes;
    if (entry.size > limit) {
      return { code: 'file-too-large', path: file };
    }
    total += entry.size;
    if (total > SKILL_LIMITS.bundleBytes) {
      return { code: 'bundle-too-large' };
    }
  }
  return undefined;
}

/** Name and description from the SKILL.md frontmatter. */
export function readFrontmatter(snapshot: {
  name?: unknown;
  description?: unknown;
}): { name: string } | SkillFileRefusal {
  const { name, description } = snapshot;
  if (
    typeof name !== 'string' ||
    name.length > SKILL_LIMITS.nameChars ||
    !SKILL_NAME_PATTERN.test(name)
  ) {
    return { code: 'invalid-name' };
  }
  if (
    typeof description !== 'string' ||
    description.trim().length === 0 ||
    Array.from(description).length > SKILL_LIMITS.descriptionChars
  ) {
    return { code: 'invalid-description' };
  }
  return { name };
}

// Test-only publication of a skill specimen as Mastra would pin it: bytes in an InMemoryBlobStore, a
// CompositeVersionedSkillSource over the stored tree, a `Workspace({skills, skillSource})`, then the WVW-05
// `skillToolBindings` (`skill`, `skill_read`). Erasable TypeScript only. Nothing here touches a network.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { InMemoryBlobStore } from '@mastra/core/storage';
import {
  CompositeVersionedSkillSource,
  Workspace,
} from '@mastra/core/workspace';
import { skillToolBindings } from '@offscreen/agents/composition';
import type { LocalToolBinding } from '@offscreen/agents/composition';

const SKILLS_ROOT = path.resolve(import.meta.dirname, 'skills');
export const SKILL_NAMES = ['evidence-review', 'scoped-revision'] as const;
export type SkillName = (typeof SKILL_NAMES)[number];
/** The version recorded for both specimens (their `metadata.version`). */
export const SKILL_VERSION = '1.1';

const sha256 = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(bytes).digest('hex');
const digestOf = (entries: readonly (readonly [string, string])[]): string =>
  sha256(
    [...entries]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([file, hash]) => `${file}:${hash}\n`)
      .join(''),
  );

/** The specimen's files as bytes, read from the fixed fixture directory. */
export function readSkillFiles(
  name: SkillName,
): { path: string; bytes: Uint8Array }[] {
  const dir = path.join(SKILLS_ROOT, name);
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name);
      return {
        path: path.relative(dir, full).split(path.sep).join('/'),
        bytes: new Uint8Array(readFileSync(full)),
      };
    });
}

/** Digest computed straight from the directory bytes. */
export const directorySkillDigest = (name: SkillName): string =>
  digestOf(
    readSkillFiles(name).map(
      (file) => [file.path, sha256(file.bytes)] as const,
    ),
  );

export interface PublishedSkill {
  readonly id: SkillName;
  readonly version: string;
  /** Digest computed from the published (blob-addressed) tree, not from the directory. */
  readonly digest: string;
  readonly bindings: LocalToolBinding[];
  readonly summary: string;
}

export async function publishSkill(name: SkillName): Promise<PublishedSkill> {
  const blobs = new InMemoryBlobStore();
  await blobs.init();
  const entries: Record<string, { blobHash: string; size: number }> = {};
  for (const file of readSkillFiles(name)) {
    const hash = sha256(file.bytes);
    await blobs.put({
      hash,
      content: Buffer.from(file.bytes).toString('utf8'),
      size: file.bytes.length,
      createdAt: new Date(0),
    });
    entries[file.path] = { blobHash: hash, size: file.bytes.length };
  }
  const source = new CompositeVersionedSkillSource(
    [{ dirName: name, tree: { entries }, versionCreatedAt: new Date(0) }],
    blobs,
  );
  const workspace = new Workspace({ skills: ['/'], skillSource: source });
  const listed = (await workspace.skills?.list()) ?? [];
  const found = listed.find((skill) => skill.name === name);
  if (found === undefined) {
    throw new Error(`skill specimen missing: ${name}`);
  }
  return {
    id: name,
    version: SKILL_VERSION,
    digest: digestOf(
      Object.entries(entries).map(
        ([file, entry]) => [file, entry.blobHash] as const,
      ),
    ),
    bindings: skillToolBindings(workspace),
    summary: `- ${found.name}: ${found.description}`,
  };
}

import { createHash } from 'node:crypto';
import { sql, eq } from 'drizzle-orm';
import type { SkillSource } from '@mastra/core/workspace';
import { collectSkillForPublish } from '@mastra/core/workspace';
import type { SkillVersionTree, StorageBlobEntry } from '@mastra/core/storage';
import type { Db } from '@offscreen/db';
import { canonicalDigest } from '../canonical.js';
import { skillVersion } from '../db/tables.js';
import { PostgresBlobStore, verifySkillTreeBlobs } from './blob-store.js';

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

export type SkillRefusal =
  | 'missing-skill-md'
  | 'unreadable-skill'
  | 'invalid-name'
  | 'invalid-description'
  | 'too-many-files'
  | 'bundle-too-large'
  | 'file-too-large'
  | 'invalid-path'
  | 'script-or-unsupported-file'
  | 'binary-file'
  | 'integrity-mismatch';

export interface PreparedSkill {
  name: string;
  /** SHA-256 of the canonical tree JSON: the version identity a mission captures. */
  digest: string;
  tree: SkillVersionTree;
  blobs: StorageBlobEntry[];
}

export type PrepareResult =
  | { status: 'prepared'; skill: PreparedSkill }
  | { status: 'refused'; code: SkillRefusal; path?: string };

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
  if (segments.length < 2 || !RESOURCE_ROOTS.has(segments[0] as string)) {
    return false;
  }
  return segments.every(
    (segment) =>
      SEGMENT.test(segment) &&
      !segment.endsWith('.') &&
      !RESERVED_DEVICE.test(segment.split('.')[0] as string),
  );
}

/**
 * Collect with Mastra, then run the strict profile once, before anything is
 * stored. Pure over the source: no database, no clock in the identity.
 */
export async function prepareSkill(
  source: SkillSource,
  path: string,
): Promise<PrepareResult> {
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
  const refuse = (code: SkillRefusal, offending?: string): PrepareResult =>
    offending === undefined
      ? { status: 'refused', code }
      : { status: 'refused', code, path: offending };

  // 1. Name and description from the SKILL.md frontmatter.
  const name = snapshot.name;
  if (
    typeof name !== 'string' ||
    name.length > SKILL_LIMITS.nameChars ||
    !SKILL_NAME_PATTERN.test(name)
  ) {
    return refuse('invalid-name');
  }
  const description = snapshot.description;
  if (
    typeof description !== 'string' ||
    description.trim().length === 0 ||
    Array.from(description).length > SKILL_LIMITS.descriptionChars
  ) {
    return refuse('invalid-description');
  }

  // 2. File set: counts, paths, types and sizes, from the manifest.
  const entries = Object.entries(tree.entries);
  if (entries.length > SKILL_LIMITS.files) {
    return refuse('too-many-files');
  }
  let total = 0;
  for (const [file, entry] of entries) {
    if (!validPath(file)) {
      return refuse('invalid-path', file);
    }
    if (file !== 'SKILL.md' && !ALLOWED_EXTENSION.test(file)) {
      return refuse('script-or-unsupported-file', file);
    }
    if (entry.encoding === 'base64') {
      return refuse('binary-file', file);
    }
    const limit =
      file === 'SKILL.md'
        ? SKILL_LIMITS.skillMdBytes
        : SKILL_LIMITS.resourceBytes;
    if (entry.size > limit) {
      return refuse('file-too-large', file);
    }
    total += entry.size;
    if (total > SKILL_LIMITS.bundleBytes) {
      return refuse('bundle-too-large');
    }
  }

  // 3. Stored bytes must match their hash: the digest names exactly these bytes.
  if (!blobsMatchHashes(blobs)) {
    return refuse('unreadable-skill');
  }

  // Identity is the canonical tree; absent optional fields are dropped.
  const digest = canonicalDigest(tree);
  return { status: 'prepared', skill: { name, digest, tree, blobs } };
}

const blobsMatchHashes = (blobs: StorageBlobEntry[]) =>
  blobs.every(
    (blob) =>
      createHash('sha256').update(blob.content, 'utf8').digest('hex') ===
      blob.hash,
  );

/** Whether a prepared skill's tree has the claimed digest and its blobs are exactly the tree's bytes. */
async function preparedSkillIntact(skill: PreparedSkill): Promise<boolean> {
  const blobs = new Map(skill.blobs.map((blob) => [blob.hash, blob]));
  return (
    blobsMatchHashes(skill.blobs) &&
    (await verifySkillTreeBlobs(
      { getMany: async () => blobs },
      skill.tree,
      skill.digest,
    ))
  );
}

export type PublishResult =
  | { status: 'refused'; code: SkillRefusal; path?: string }
  | {
      status: 'published';
      skillVersionId: string;
      name: string;
      version: number;
      digest: string;
      /** False when the identical version already existed. */
      created: boolean;
    };

/**
 * Publish one skill version: blobs and version in one transaction. The digest
 * is the identity, so republishing identical content returns the existing
 * version. A per-name advisory lock serializes version numbering. A version is
 * recorded only when the prepared tree has its claimed digest and the stored
 * blobs, including any reused from earlier versions, are exactly its bytes;
 * stored blobs are never rewritten.
 */
export async function persistPreparedSkill(
  db: Db,
  skill: PreparedSkill,
): Promise<PublishResult> {
  if (!(await preparedSkillIntact(skill))) {
    return { status: 'refused', code: 'integrity-mismatch' };
  }
  return db.transaction(async (tx): Promise<PublishResult> => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${'skill_version:' + skill.name}, 0))`,
    );
    const blobStore = new PostgresBlobStore(tx);
    const [existing] = await tx
      .select()
      .from(skillVersion)
      .where(eq(skillVersion.digest, skill.digest));
    if (!existing) {
      await blobStore.putMany(skill.blobs);
    }
    // Inserting keeps any stored copy of a hash, so the stored bytes are what is checked.
    const tree = (existing?.tree ?? skill.tree) as SkillVersionTree;
    if (!(await verifySkillTreeBlobs(blobStore, tree, skill.digest))) {
      return { status: 'refused', code: 'integrity-mismatch' };
    }
    if (existing) {
      const { id: skillVersionId, name, version, digest } = existing;
      return {
        status: 'published',
        skillVersionId,
        name,
        version,
        digest,
        created: false,
      };
    }
    const [latest] = await tx
      .select({
        version: sql<number>`coalesce(max(${skillVersion.version}), 0)`,
      })
      .from(skillVersion)
      .where(eq(skillVersion.name, skill.name));
    const version = (latest?.version ?? 0) + 1;
    const skillVersionId = crypto.randomUUID();
    await tx.insert(skillVersion).values({
      id: skillVersionId,
      name: skill.name,
      version,
      digest: skill.digest,
      tree: skill.tree,
    });
    return {
      status: 'published',
      skillVersionId,
      name: skill.name,
      version,
      digest: skill.digest,
      created: true,
    };
  });
}

export async function publishSkill(
  db: Db,
  source: SkillSource,
  path: string,
): Promise<PublishResult> {
  const prepared = await prepareSkill(source, path);
  if (prepared.status === 'refused') {
    return prepared;
  }
  return persistPreparedSkill(db, prepared.skill);
}

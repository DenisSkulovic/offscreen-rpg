import { createHash } from 'node:crypto';
import type { SkillVersionTree, StorageBlobEntry } from '@mastra/core/storage';
import { canonicalDigest } from '../canonical.rules.js';
import type { PreparedSkill } from './skill.types.js';

export const hasTreeDigest = (
  tree: SkillVersionTree,
  expectedDigest: string,
): boolean => canonicalDigest(tree) === expectedDigest;

/** The distinct blob hashes a tree refers to. */
export const listBlobHashes = (tree: SkillVersionTree): string[] => [
  ...new Set(Object.values(tree.entries).map((entry) => entry.blobHash)),
];

/** Every entry's blob is present, with the entry's hash and UTF-8 byte length. */
export function matchesTreeBlobs(
  tree: SkillVersionTree,
  blobs: ReadonlyMap<string, StorageBlobEntry>,
): boolean {
  return Object.values(tree.entries).every((entry) => {
    const blob = blobs.get(entry.blobHash);
    return (
      blob?.hash === entry.blobHash &&
      blob.size === entry.size &&
      Buffer.byteLength(blob.content, 'utf8') === entry.size &&
      createHash('sha256').update(blob.content, 'utf8').digest('hex') ===
        entry.blobHash
    );
  });
}

/**
 * Whether a prepared skill's tree has the claimed digest and its blobs are
 * exactly the tree's: one entry per distinct referenced hash, none extra, each
 * with matching bytes and length.
 */
export function isPreparedSkillIntact(skill: PreparedSkill): boolean {
  const referenced = listBlobHashes(skill.tree);
  const blobs = new Map(skill.blobs.map((blob) => [blob.hash, blob]));
  // The match finds every referenced hash, so equal sizes mean equal sets.
  return (
    blobs.size === skill.blobs.length &&
    blobs.size === referenced.length &&
    hasTreeDigest(skill.tree, skill.digest) &&
    matchesTreeBlobs(skill.tree, blobs)
  );
}

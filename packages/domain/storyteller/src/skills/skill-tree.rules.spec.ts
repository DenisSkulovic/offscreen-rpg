import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { SkillVersionTree, StorageBlobEntry } from '@mastra/core/storage';
import { canonicalDigest } from '../canonical.rules.js';
import {
  hasTreeDigest,
  isPreparedSkillIntact,
  listBlobHashes,
  matchesTreeBlobs,
} from './skill-tree.rules.js';
import type { PreparedSkill } from './skill.types.js';

const blob = (content: string): StorageBlobEntry => ({
  hash: createHash('sha256').update(content, 'utf8').digest('hex'),
  content,
  size: Buffer.byteLength(content, 'utf8'),
  createdAt: new Date(0),
});
const skillMd = blob('é Write with restraint.\n');
const beats = blob('# Beats\n');
const entry = ({ hash, size }: StorageBlobEntry) => ({ blobHash: hash, size });
const tree: SkillVersionTree = {
  entries: {
    'SKILL.md': entry(skillMd),
    'references/beats.md': entry(beats),
    'references/again.md': entry(beats),
  },
};
const skill: PreparedSkill = {
  name: 'pacing',
  digest: canonicalDigest(tree),
  tree,
  blobs: [skillMd, beats],
};
const stored = (...blobs: StorageBlobEntry[]) =>
  new Map(blobs.map((each) => [each.hash, each]));

test('STL-30 a tree names each distinct blob once', () => {
  assert.deepEqual(listBlobHashes(tree), [skillMd.hash, beats.hash]);
});

test('STL-44 an intact tree matches its digest and blobs; a tampered blob or tree does not', () => {
  assert.equal(hasTreeDigest(tree, skill.digest), true);
  assert.equal(matchesTreeBlobs(tree, stored(skillMd, beats)), true);
  const wrongTree = {
    entries: {
      ...tree.entries,
      'references/beats.md': { ...entry(beats), size: beats.size + 1 },
    },
  };
  assert.equal(hasTreeDigest(wrongTree, skill.digest), false);
  assert.equal(matchesTreeBlobs(wrongTree, stored(skillMd, beats)), false);
  for (const [label, bad] of [
    ['other bytes', { ...beats, content: '# Beatz\n' }],
    ['other declared size', { ...beats, size: beats.size + 1 }],
    ['other hash', { ...beats, hash: 'f'.repeat(64) }],
  ] as const) {
    const blobs = stored(skillMd);
    blobs.set(beats.hash, bad);
    assert.equal(matchesTreeBlobs(tree, blobs), false, label);
  }
  assert.equal(matchesTreeBlobs(tree, stored(skillMd)), false);
});

test('STL-44 a prepared skill whose digest or bytes are not the tree is not intact', () => {
  assert.equal(isPreparedSkillIntact(skill), true);
  // A declared size that is not the UTF-8 length, consistent everywhere else.
  const resized: SkillVersionTree = {
    entries: {
      ...tree.entries,
      'SKILL.md': { ...entry(skillMd), size: skillMd.size + 1 },
    },
  };
  for (const [label, bad] of Object.entries({
    digest: { ...skill, digest: '0'.repeat(64) },
    repeated: { ...skill, blobs: [...skill.blobs, skillMd] },
    unreferenced: {
      ...skill,
      blobs: [...skill.blobs, blob('# Unreferenced\n')],
    },
    resized: {
      ...skill,
      tree: resized,
      digest: canonicalDigest(resized),
      blobs: [{ ...skillMd, size: skillMd.size + 1 }, beats],
    },
    missing: { ...skill, blobs: [beats] },
    altered: {
      ...skill,
      blobs: [{ ...skillMd, content: `${skillMd.content}x` }, beats],
    },
  })) {
    assert.equal(isPreparedSkillIntact(bad), false, label);
  }
});

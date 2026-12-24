import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  addSkill,
  declaredSkill,
  decodeUtf8Fatal,
  requireProfiles,
} from './release-tree.rules.js';

test('PUB-4 a body keeps a leading byte order mark and a manifest drops it', () => {
  const bytes = Buffer.from('\ufeffa', 'utf8');
  assert.equal(decodeUtf8Fatal(bytes, 'keep'), '\ufeffa');
  assert.equal(decodeUtf8Fatal(bytes, 'strip'), 'a');
});

test('PUB-4 a NUL byte and invalid UTF-8 are refused', () => {
  assert.throws(() => decodeUtf8Fatal(Buffer.from('a\0b'), 'keep'), {
    code: 'nul-byte',
  });
  assert.throws(() => decodeUtf8Fatal(Buffer.from([0xff]), 'keep'), {
    code: 'invalid-utf8',
  });
});

test('PUB-2 a tree with no profile folder is refused', () => {
  assert.throws(() => requireProfiles([]), { code: 'no-profiles' });
  assert.deepEqual(requireProfiles(['novelist']), ['novelist']);
});

const DAY = new Date(0);

/** What `prepare` answers for the folder of one skill. */
function prepared(name: string, content = '# Craft') {
  const skill = {
    name,
    digest: 'a'.repeat(64),
    tree: { entries: {} },
    blobs: [
      { hash: 'b'.repeat(64), content, size: content.length, createdAt: DAY },
    ],
  };
  return { status: 'prepared' as const, skill };
}

/** The skills of a tree whose folders were prepared so. */
function skillsOf(...folders: [string, Parameters<typeof addSkill>[2]][]) {
  const byName: Parameters<typeof addSkill>[0] = new Map();
  for (const [folder, result] of folders) {
    addSkill(byName, folder, result);
  }
  return byName;
}

test('PUB-2 a skill whose name and digest are the declared ones is the one published', () => {
  const craft = prepared('craft');
  const entry = {
    name: 'craft',
    sourceVersion: '1',
    treeDigest: craft.skill.digest,
  };
  assert.equal(
    declaredSkill('novelist', entry, skillsOf(['craft', craft])),
    craft.skill,
  );
});

test('PUB-2 a skill that differs from the digest its manifest declares is refused', () => {
  const entry = {
    name: 'craft',
    sourceVersion: '1',
    treeDigest: 'f'.repeat(64),
  };
  assert.throws(
    () =>
      declaredSkill('novelist', entry, skillsOf(['craft', prepared('craft')])),
    { code: 'tree-digest-mismatch' },
  );
});

test.each([
  [
    'that the Storyteller refuses',
    'skill-refused',
    ['craft', { status: 'refused', code: 'missing-skill-md' }],
  ],
  ['under another name', 'skill-name-mismatch', ['renamed', prepared('craft')]],
  ['with a NUL byte', 'nul-byte', ['craft', prepared('craft', 'a\0b')]],
] satisfies [string, string, Parameters<typeof skillsOf>[0]][])(
  'PUB-2 a skill folder %s is refused as %s',
  (_name, code, folder) => {
    assert.throws(() => skillsOf(folder), { code });
  },
);

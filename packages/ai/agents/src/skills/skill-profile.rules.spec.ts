import assert from 'node:assert/strict';
import { test } from 'vitest';
import { findFileSetRefusal, readFrontmatter } from './skill-profile.rules.js';

const file = (size = 1) => ({ blobHash: 'h', size });
const refusal = (entries: Record<string, ReturnType<typeof file>>) =>
  findFileSetRefusal({ entries });
const skill = { 'SKILL.md': file() };
const files = (count: number, size = 1, prefix = 'f') =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `references/${prefix}${String(i)}.md`,
      file(size),
    ]),
  );
const KIB = 1024;

test('AGT-191 SKILL.md and .md, .txt and .json files under references and assets are admitted', () => {
  assert.equal(
    refusal({
      ...skill,
      'references/a.md': file(),
      'assets/b.txt': file(),
      'assets/c/d.json': file(),
    }),
    undefined,
  );
});

test('AGT-191 a script file or another type is refused by name', () => {
  for (const path of [
    'references/run.sh',
    'assets/tool.py',
    'assets/pic.png',
  ]) {
    assert.deepEqual(refusal({ ...skill, [path]: file() }), {
      code: 'script-or-unsupported-file',
      path,
    });
  }
});

test('AGT-191 a binary file is refused whatever its name', () => {
  assert.deepEqual(
    findFileSetRefusal({
      entries: { 'assets/a.md': { ...file(), encoding: 'base64' } },
    }),
    { code: 'binary-file', path: 'assets/a.md' },
  );
});

test('AGT-191 AGT-197 paths are at most 256 characters and 4 segments, under references or assets, of safe segments only', () => {
  // `references/` and `.md` are 14 characters.
  assert.equal(
    refusal({ [`references/${'a'.repeat(242)}.md`]: file() }),
    undefined,
  );
  assert.equal(refusal({ 'references/a/b/c.md': file() }), undefined);
  for (const path of [
    `references/${'a'.repeat(243)}.md`,
    `references/${'a'.repeat(250)}.md`,
    'references/a/b/c/d.md',
    'references/has space.md',
    'references/é.md',
    'references/Upper.md',
    'references/con.md',
    'references/lpt1.md',
    'references/trailing.',
    'references/.hidden.md',
    'references//a.md',
    'references/../a.md',
    'scripts/run.sh',
    'notes.md',
    'references',
    '',
  ]) {
    assert.deepEqual(
      refusal({ [path]: file() }),
      { code: 'invalid-path', path },
      path,
    );
  }
});

test('AGT-197 SKILL.md is at most 64 KiB and every other file at most 32 KiB', () => {
  assert.equal(refusal({ 'SKILL.md': file(64 * KIB) }), undefined);
  assert.deepEqual(refusal({ 'SKILL.md': file(64 * KIB + 1) }), {
    code: 'file-too-large',
    path: 'SKILL.md',
  });
  assert.equal(refusal({ 'references/a.md': file(32 * KIB) }), undefined);
  assert.deepEqual(refusal({ 'references/a.md': file(32 * KIB + 1) }), {
    code: 'file-too-large',
    path: 'references/a.md',
  });
});

test('AGT-197 a skill holds at most 32 files and 256 KiB in all', () => {
  assert.equal(refusal({ ...skill, ...files(31) }), undefined);
  assert.deepEqual(refusal({ ...skill, ...files(32) }), {
    code: 'too-many-files',
  });
  const full = { ...files(8, 32 * KIB), 'SKILL.md': file(0) };
  assert.equal(refusal(full), undefined);
  assert.deepEqual(refusal({ ...full, 'SKILL.md': file(1) }), {
    code: 'bundle-too-large',
  });
});

test('AGT-191 AGT-197 a skill name is at most 64 characters of lowercase words joined by hyphens', () => {
  const name = (value: unknown) =>
    readFrontmatter({ name: value, description: 'd' });
  assert.deepEqual(name('a'.repeat(64)), { name: 'a'.repeat(64) });
  assert.deepEqual(name('scene-beats-2'), { name: 'scene-beats-2' });
  for (const bad of [
    'a'.repeat(65),
    'Bad_Name',
    '-a',
    'a-',
    'a--b',
    '',
    1,
    undefined,
  ]) {
    assert.deepEqual(name(bad), { code: 'invalid-name' }, String(bad));
  }
});

test('AGT-191 AGT-197 a skill description is nonblank and at most 1024 characters', () => {
  const described = (description: unknown) =>
    readFrontmatter({ name: 'pacing', description });
  assert.deepEqual(described('d'.repeat(1024)), { name: 'pacing' });
  // An astral character is one character here.
  assert.deepEqual(described('😀'.repeat(1024)), { name: 'pacing' });
  for (const bad of ['   ', 'd'.repeat(1025), 1, undefined]) {
    assert.deepEqual(described(bad), { code: 'invalid-description' });
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  toBasename,
  toFileEntries,
  toLogicalPath,
} from './file-entries.mapper.js';

test('DC-61 a mount path becomes a logical path, the root empty, and an invalid one nothing', () => {
  for (const root of ['', '/', '.', '/./', '//']) {
    assert.equal(toLogicalPath(root), '', JSON.stringify(root));
  }
  assert.equal(toLogicalPath('/a/b.md/'), 'a/b.md');
  for (const bad of ['../etc/passwd', '/a/../b', 'a\\b', 'C:\\x', 'a\0b']) {
    assert.equal(toLogicalPath(bad), undefined, JSON.stringify(bad));
  }
});

test('DC-60 the base name of a path is its last segment, and of the root a slash', () => {
  assert.equal(toBasename(''), '/');
  assert.equal(toBasename('a/b.md'), 'b.md');
  assert.equal(toBasename('a'), 'a');
});

const stamp = '2026-01-01T00:00:00Z';
const rows = [
  { path: 'a.md', utf8Bytes: 1, modifiedAt: stamp },
  { path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp },
  { path: 'notes/deep/c.txt', utf8Bytes: 3, modifiedAt: stamp },
];
const file = (name: string, size: number) => ({ name, type: 'file', size });
const dir = (name: string) => ({ name, type: 'directory' });

test('DC-60 a listing derives immediate children and directories from document paths', () => {
  assert.deepEqual(toFileEntries(rows, ''), [file('a.md', 1), dir('notes')]);
  assert.deepEqual(toFileEntries(rows.slice(1), 'notes'), [
    file('b.md', 2),
    dir('deep'),
  ]);
});

test('DC-60 a recursive listing names relative paths down to the depth asked', () => {
  assert.deepEqual(toFileEntries(rows, '', { recursive: true }), [
    file('a.md', 1),
    dir('notes'),
    file('notes/b.md', 2),
    dir('notes/deep'),
    file('notes/deep/c.txt', 3),
  ]);
  assert.deepEqual(toFileEntries(rows, '', { recursive: true, maxDepth: 1 }), [
    file('a.md', 1),
    dir('notes'),
    file('notes/b.md', 2),
    dir('notes/deep'),
  ]);
});

test('DC-60 an extension, with or without its dot, keeps matching files and every directory', () => {
  for (const extension of ['.txt', 'txt', ['txt']]) {
    assert.deepEqual(toFileEntries(rows, '', { recursive: true, extension }), [
      dir('notes'),
      dir('notes/deep'),
      file('notes/deep/c.txt', 3),
    ]);
  }
});

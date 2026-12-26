import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  assertRelativeWithinRoot,
  parseLogicalPath,
  rejectPath,
} from './source-path.rules.js';

test('CPK-28 a refusal names what was refused and the path', () => {
  assert.throws(() => rejectPath('a/b', 'is wrong'), {
    message: 'Source read is wrong: a/b',
  });
});

test('CPK-28 a logical path is split at its forward slashes', () => {
  assert.deepEqual(parseLogicalPath('notes/entry.md'), ['notes', 'entry.md']);
  assert.deepEqual(parseLogicalPath('..a/.b'), ['..a', '.b']);
});

test('CPK-28 an empty path, NUL, a backslash, an absolute path and an empty or dot component are refused', () => {
  assert.throws(() => parseLogicalPath(''), /path is invalid: \(empty\)$/);
  assert.throws(() => parseLogicalPath('a\u0000'), /path is invalid/);
  assert.throws(() => parseLogicalPath('a\\b'), /path is invalid/);
  assert.throws(() => parseLogicalPath('/etc/x'), /path must be relative/);
  for (const path of ['a//b', 'a/', '.', 'a/./b', '..', 'a/../b', '../x']) {
    assert.throws(() => parseLogicalPath(path), /path is invalid/, path);
  }
});

test('CPK-28 only a candidate below the root is within it', () => {
  for (const candidate of ['/a/root/x', '/a/root/..x', '/a/root/d/x']) {
    assert.doesNotThrow(() => {
      assertRelativeWithinRoot('/a/root', candidate, 'x');
    }, candidate);
  }
  for (const candidate of ['/a/root', '/a', '/a/other', '/a/rootx']) {
    assert.throws(
      () => {
        assertRelativeWithinRoot('/a/root', candidate, 'x');
      },
      /path escapes source directory: x/,
      candidate,
    );
  }
});

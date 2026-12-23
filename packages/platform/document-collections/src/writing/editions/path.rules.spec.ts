import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathSetCollision, pathViolation } from './path.rules.js';

test('DC-17 DC-86 each broken path rule is named; a path is never normalized', () => {
  for (const [path, reason] of [
    ['', 'empty-segment'],
    ['/a', 'empty-segment'],
    ['a/', 'empty-segment'],
    ['a//b', 'empty-segment'],
    ['a/./b', 'dot-segment'],
    ['a/../b', 'dot-segment'],
    ['a\\b', 'forbidden-character'],
    ['a:b', 'forbidden-character'],
    ['a\0b', 'forbidden-character'],
    ['a\tb', 'forbidden-character'],
    ['a\u001fb', 'forbidden-character'],
    ['a\u007fb', 'forbidden-character'],
    ['a\u0085b', 'forbidden-character'],
    ['a\u009fb', 'forbidden-character'],
    ['x/'.repeat(16) + 'y', 'too-many-segments'],
    ['a'.repeat(321), 'too-long'],
    ['😀'.repeat(161), 'too-long'],
    ['\ud800', 'ill-formed'],
    ['e\u0301.md', 'not-nfc'],
  ] as const) {
    assert.equal(pathViolation(path), reason, JSON.stringify(path));
  }
});

test('DC-17 DC-86 valid paths at every limit are accepted', () => {
  for (const path of [
    'a/b/c.md',
    'Ünï/ça.md',
    'e\u0301.md'.normalize('NFC'),
    'a b~c\u00a0d',
    '...',
    'x/'.repeat(15) + 'y', // 16 segments
    'é'.repeat(300),
    '世'.repeat(320), // 960 UTF-8 bytes
  ]) {
    assert.equal(pathViolation(path), undefined, JSON.stringify(path));
  }
});

test('DC-86 a path is at most 320 UTF-16 units, so an emoji at the boundary counts two', () => {
  assert.equal(pathViolation('😀'.repeat(160)), undefined);
  assert.equal(pathViolation('a'.repeat(318) + '😀'), undefined);
  assert.equal(pathViolation('a'.repeat(319) + '😀'), 'too-long');
});

test('DC-18 the final path set refuses duplicates and a path that is the folder of another, and accepts a swap', () => {
  assert.equal(pathSetCollision(['a/b', 'a/c', 'b']), undefined);
  assert.equal(pathSetCollision(['a', 'b']), undefined); // result of swapping a<->b
  assert.deepEqual(pathSetCollision(['a', 'a']), {
    path: 'a',
    kind: 'duplicate',
    other: 'a',
  });
  assert.deepEqual(pathSetCollision(['a', 'a/b']), {
    path: 'a/b',
    kind: 'file-under-file',
    other: 'a',
  });
  assert.deepEqual(pathSetCollision(['x/y/z', 'x/y']), {
    path: 'x/y/z',
    kind: 'file-under-file',
    other: 'x/y',
  });
  // Case-sensitive: a and A are distinct.
  assert.equal(pathSetCollision(['a', 'A', 'B/b']), undefined);
});

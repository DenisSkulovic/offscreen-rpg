import { expect, test } from 'vitest';
import { pathSetCollision, pathViolation } from './path.rules.js';

test.each([
  { name: 'without text', path: '', reason: 'empty_segment' },
  { name: 'with a leading slash', path: '/a', reason: 'empty_segment' },
  { name: 'with a trailing slash', path: 'a/', reason: 'empty_segment' },
  { name: 'with a double slash', path: 'a//b', reason: 'empty_segment' },
  { name: 'with a dot segment', path: 'a/./b', reason: 'dot_segment' },
  { name: 'with a parent segment', path: 'a/../b', reason: 'dot_segment' },
  { name: 'with a backslash', path: 'a\\b', reason: 'forbidden_character' },
  { name: 'with a colon', path: 'a:b', reason: 'forbidden_character' },
  { name: 'with NUL', path: 'a\0b', reason: 'forbidden_character' },
  { name: 'with a tab', path: 'a\tb', reason: 'forbidden_character' },
  { name: 'with U+001F', path: 'a\u001fb', reason: 'forbidden_character' },
  { name: 'with U+007F', path: 'a\u007fb', reason: 'forbidden_character' },
  { name: 'with U+0085', path: 'a\u0085b', reason: 'forbidden_character' },
  { name: 'with U+009F', path: 'a\u009fb', reason: 'forbidden_character' },
  {
    name: 'of 17 segments',
    path: `${'x/'.repeat(16)}y`,
    reason: 'too_many_segments',
  },
  { name: 'of 321 letters', path: 'a'.repeat(321), reason: 'too_long' },
  { name: 'of 161 emoji', path: '😀'.repeat(161), reason: 'too_long' },
  { name: 'with a lone surrogate', path: '\ud800', reason: 'ill_formed' },
  { name: 'that is not in NFC', path: 'e\u0301.md', reason: 'not_nfc' },
])(
  'DC-17 DC-86 DC-103 DC-128 a path $name breaks the rule $reason',
  ({ path, reason }) => {
    expect(pathViolation(path)).toBe(reason);
  },
);

test.each([
  { name: 'in a folder', path: 'a/b/c.md' },
  { name: 'of accented letters in NFC', path: 'Ünï/ça.md' },
  { name: 'with spaces', path: 'a b~c\u00a0d' },
  { name: 'of three dots', path: '...' },
  { name: 'of 16 segments', path: `${'x/'.repeat(15)}y` },
  { name: 'of 160 emoji', path: '😀'.repeat(160) },
  { name: 'of 960 bytes', path: '世'.repeat(320) },
])('DC-17 DC-86 DC-103 a path $name is valid', ({ path }) => {
  expect(pathViolation(path)).toBe(undefined);
});

test.each([
  { name: 'in different folders', paths: ['a/b', 'a/c', 'b'] },
  { name: 'that differ in case', paths: ['a', 'A', 'B/b'] },
])('DC-18 paths $name do not collide', ({ paths }) => {
  expect(pathSetCollision(paths)).toBe(undefined);
});

test.each([
  {
    name: 'that is there twice',
    paths: ['a', 'a'],
    collision: { path: 'a', kind: 'duplicate', other: 'a' },
  },
  {
    name: 'under a document',
    paths: ['a', 'a/b'],
    collision: { path: 'a/b', kind: 'file_under_file', other: 'a' },
  },
  {
    name: 'under a document that comes later',
    paths: ['x/y/z', 'x/y'],
    collision: { path: 'x/y/z', kind: 'file_under_file', other: 'x/y' },
  },
])('DC-18 a path $name collides', ({ paths, collision }) => {
  expect(pathSetCollision(paths)).toStrictEqual(collision);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePathCursor, encodePathCursor } from './path-cursor.rules.js';

test('DC-40 a path cursor is bound to its exact view', () => {
  const cursor = encodePathCursor(['c', 2], 'a/b.md');
  assert.equal(decodePathCursor(['c', 2], cursor), 'a/b.md');
  assert.equal(decodePathCursor(['c', 3], cursor), undefined);
  assert.equal(decodePathCursor(['c', 2], '!!'), undefined);
});

test('DC-40 DC-53 a continuation that is not an object, is foreign or carries a NUL path is refused', () => {
  const view = ['c', 2];
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  for (const bad of [
    Buffer.from('{', 'utf8').toString('base64url'),
    encode(null),
    encode(7),
    encode({ p: 'a.md' }),
    encode({ h: 'x', p: 'a.md' }),
    encodePathCursor(['other'], 'a.md'),
    encodePathCursor(view, 'a\0b'),
    'a'.repeat(5000),
  ]) {
    assert.equal(decodePathCursor(view, bad), undefined, bad.slice(0, 20));
  }
  assert.equal(
    decodePathCursor(view, encodePathCursor(view, 'a/b.md')),
    'a/b.md',
  );
});

test('DC-40 a cursor longer than 4,096 characters is refused even when it is well formed', () => {
  const long = encodePathCursor(['c'], 'p'.repeat(4000));
  assert.ok(long.length > 4096);
  assert.equal(decodePathCursor(['c'], long), undefined);
});

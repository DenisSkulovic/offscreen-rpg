import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodePathCursor,
  encodePathCursor,
} from '../../src/editions/path-cursor.rules.js';
import {
  MAX_WINDOW_UNITS,
  windowUtf16,
} from '../../src/editions/range.rules.js';

test('a window is bounded, explicit and never clips a requested end', () => {
  const text = 'a'.repeat(MAX_WINDOW_UNITS - 1) + '\u{1F600}tail';
  const first = windowUtf16(text);
  assert.ok(first.kind === 'ok');
  assert.equal(first.end, MAX_WINDOW_UNITS - 1);
  assert.equal(first.nextStart, first.end);
  const rest = windowUtf16(text, first.nextStart);
  assert.ok(rest.kind === 'ok');
  assert.equal(rest.nextStart, undefined);
  assert.equal(first.text + rest.text, text);
  assert.equal(
    windowUtf16(text, 0, MAX_WINDOW_UNITS + 1).kind,
    'invalid-range',
  );
  assert.equal(windowUtf16('abc', 0, 4).kind, 'invalid-range');
  assert.equal(windowUtf16('abc', 4).kind, 'invalid-range');
});

test('a path cursor is bound to its exact view', () => {
  const cursor = encodePathCursor(['c', 2], 'a/b.md');
  assert.equal(decodePathCursor(['c', 2], cursor), 'a/b.md');
  assert.equal(decodePathCursor(['c', 3], cursor), undefined);
  assert.equal(decodePathCursor(['c', 2], '!!'), undefined);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_WINDOW_UNITS, sliceUtf16, windowUtf16 } from './range.rules.js';

test('DC-41 an explicit range is exact; out of bounds, reversed, fractional or pair-splitting is invalid-range', () => {
  const text = 'a😀b'; // UTF-16 length 4
  assert.deepEqual(sliceUtf16(text, 0), { kind: 'ok', text });
  for (const [start, end, expected] of [
    [0, 4, text],
    [1, 3, '😀'],
    [3, 4, 'b'],
    [4, 4, ''],
  ] as const) {
    assert.deepEqual(sliceUtf16(text, start, end), {
      kind: 'ok',
      text: expected,
    });
  }
  for (const [start, end] of [
    [2, 4],
    [0, 2],
    [3, 2],
    [0, 5],
    [-1, 2],
    [0.5, 2],
    [0, 3.5],
  ] as const) {
    assert.deepEqual(sliceUtf16(text, start, end), { kind: 'invalid-range' });
  }
});

test('DC-87 DC-92 a window is bounded, explicit and never clips a requested end', () => {
  assert.equal(MAX_WINDOW_UNITS, 32_768);
  const text = 'a'.repeat(MAX_WINDOW_UNITS - 1) + '\u{1F600}tail';
  const first = windowUtf16(text);
  assert.ok(first.kind === 'ok');
  assert.equal(first.start, 0);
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

test('DC-87 a window of exactly the limit is accepted and says where to continue', () => {
  const text = 'a'.repeat(MAX_WINDOW_UNITS + 1);
  for (const window of [
    windowUtf16(text),
    windowUtf16(text, 0, MAX_WINDOW_UNITS),
  ]) {
    assert.ok(window.kind === 'ok');
    assert.equal(window.text.length, MAX_WINDOW_UNITS);
    assert.equal(window.nextStart, MAX_WINDOW_UNITS);
  }
});

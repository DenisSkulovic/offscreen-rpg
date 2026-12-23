import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampLimit, MAX_PAGE, splitPage } from './page.rules.js';

test('DC-87 a page limit is held to 1 to 100, and is a whole page when not named', () => {
  assert.equal(MAX_PAGE, 100);
  for (const [asked, held] of [
    [undefined, 100],
    [-1, 1],
    [0, 1],
    [1, 1],
    [100, 100],
    [101, 100],
  ] as const) {
    assert.equal(clampLimit(asked), held, String(asked));
  }
});

test('DC-40 a page continues after its last row only when a row beyond the limit was fetched', () => {
  assert.deepEqual(splitPage([1, 2, 3], 2), {
    page: [1, 2],
    continueAfter: 2,
  });
  assert.deepEqual(splitPage([1, 2], 2), { page: [1, 2] });
  assert.deepEqual(splitPage([], 2), { page: [] });
});

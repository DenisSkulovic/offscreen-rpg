import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampHistoryLimit,
  isHistoryCursor,
  isReadableDocumentId,
} from './history.rules.js';

test('DC-42 a history cursor is a positive whole edition number', () => {
  assert.equal(isHistoryCursor(undefined), true);
  assert.equal(isHistoryCursor(1), true);
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    assert.equal(isHistoryCursor(bad), false, String(bad));
  }
});

test('DC-87 a history page holds 1 to 100 versions, a whole page when not named', () => {
  for (const [asked, held] of [
    [undefined, 100],
    [0, 1],
    [-2, 1],
    [2.9, 2],
    [100, 100],
    [101, 100],
  ] as const) {
    assert.equal(clampHistoryLimit(asked), held, String(asked));
  }
});

test('DC-58 a masked document, compared in lower case, or a non-UUID id is not read', () => {
  const id = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
  const none = new Set<string>();
  assert.equal(isReadableDocumentId(id, none), true);
  assert.equal(isReadableDocumentId('not-a-uuid', none), false);
  assert.equal(isReadableDocumentId(id.toUpperCase(), new Set([id])), false);
});

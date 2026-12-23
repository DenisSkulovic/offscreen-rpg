import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBatches } from './grep.rules.js';

test('DC-90 on-demand decode batches hold at most 8 MiB each, keep path order and never split a body', () => {
  const MiB = 1024 * 1024;
  const rows = [
    { textId: 'a', utf8Bytes: 5 * MiB },
    { textId: 'b', utf8Bytes: 3 * MiB },
    { textId: 'c', utf8Bytes: 1 },
    { textId: 'd', utf8Bytes: 8 * MiB },
    { textId: 'e', utf8Bytes: 9 * MiB },
  ];
  assert.deepEqual(decodeBatches(rows), [['a', 'b'], ['c'], ['d'], ['e']]);
  assert.deepEqual(decodeBatches([]), []);
});

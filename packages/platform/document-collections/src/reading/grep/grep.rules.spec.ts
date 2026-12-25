import { expect, test } from 'vitest';
import { decodeBatches } from './grep.rules.js';

const MiB = 1024 * 1024;

test('DC-90 bodies are decoded in path order, in batches of at most 8 MiB, and one larger body alone', () => {
  const rows = [
    { textId: 'a', utf8Bytes: 5 * MiB },
    { textId: 'b', utf8Bytes: 3 * MiB },
    { textId: 'c', utf8Bytes: 1 },
    { textId: 'd', utf8Bytes: 8 * MiB },
    { textId: 'e', utf8Bytes: 9 * MiB },
  ];

  const batches = decodeBatches(rows);

  expect(batches).toStrictEqual([['a', 'b'], ['c'], ['d'], ['e']]);
});

test('DC-90 no body gives no batch', () => {
  expect(decodeBatches([])).toStrictEqual([]);
});

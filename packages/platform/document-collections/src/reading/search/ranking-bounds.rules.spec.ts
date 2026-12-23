import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_WORKING_BODIES,
  MAX_WORKING_TOTAL_BYTES,
  rankingBatches,
  rankingPrefix,
  workingChunkRows,
} from './ranking-bounds.rules.js';

const MiB = 1024 * 1024;
const of = (sizes: number[]) =>
  sizes.map((byteLength, i) => ({ id: `d${String(i)}`, byteLength }));

test('DC-89 rankingPrefix: path-ordered prefix within 500 bodies and 64 MiB, judged before decoding', () => {
  assert.equal(MAX_WORKING_BODIES, 500);
  assert.equal(MAX_WORKING_TOTAL_BYTES, 64 * MiB);
  assert.deepEqual(rankingPrefix([]), { prefix: [], incomplete: false });
  const fits = rankingPrefix(of([32 * MiB, 32 * MiB]));
  assert.equal(fits.prefix.length, 2);
  assert.equal(fits.incomplete, false);
  // The body that would cross 64 MiB, and everything after it, is excluded.
  const cut = rankingPrefix(of([40 * MiB, 30 * MiB, 1]));
  assert.deepEqual(
    cut.prefix.map((c) => c.id),
    ['d0'],
  );
  assert.equal(cut.incomplete, true);
  // A duplicate digest is still one more body each time it occurs.
  const counted = rankingPrefix(
    Array.from({ length: 501 }, () => ({ digest: 'same', byteLength: 1 })),
  );
  assert.equal(counted.prefix.length, 500);
  assert.equal(counted.incomplete, true);
  const exact = rankingPrefix(of(Array.from({ length: 500 }, () => 1)));
  assert.equal(exact.incomplete, false);
});

test('DC-89 decode batches hold at most 50 bodies or 8 MiB, at least one, in order', () => {
  const sizes = (batches: { byteLength: number }[][]) =>
    batches.map((batch) => batch.length);
  assert.deepEqual(rankingBatches([]), []);
  assert.deepEqual(
    sizes(rankingBatches(of(Array.from({ length: 101 }, () => 1)))),
    [50, 50, 1],
  );
  assert.deepEqual(
    sizes(rankingBatches(of([5 * MiB, 3 * MiB, 1, 8 * MiB, 9 * MiB]))),
    [2, 1, 1, 1],
  );
});

const refused = (bodies: { id: string; text: string }[]) => {
  const result = workingChunkRows(bodies);
  return 'kind' in result ? result.reason : 'ok';
};
const many = (count: number, text: string) =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), text }));

test('DC-59 DC-89 ill-formed, NUL, duplicate, over 500 or over 8 MiB or 64 MiB working texts are refused', () => {
  assert.equal(
    refused([
      { id: 'a', text: 'x' },
      { id: 'a', text: 'y' },
    ]),
    'duplicate-id',
  );
  assert.equal(refused([{ id: 'a', text: 'a\0' }]), 'nul');
  assert.equal(refused([{ id: 'a', text: '\ud800' }]), 'ill-formed');
  assert.equal(
    refused([{ id: 'a', text: 'x'.repeat(8 * MiB + 1) }]),
    'too-large',
  );
  // Bytes, not characters.
  assert.equal(
    refused([{ id: 'a', text: '世'.repeat(2_796_203) }]),
    'too-large',
  );
  assert.equal(refused(many(501, 'x')), 'too-many');
  assert.equal(refused(many(9, 'x'.repeat(8 * MiB))), 'total-too-large');
});

test('DC-59 500 working texts give one row per chunk with its body and place', () => {
  assert.equal(refused(many(500, 'x')), 'ok');
  const prepared = workingChunkRows([
    { id: 'a', text: 'x'.repeat(5000) },
    { id: 'e', text: '' },
  ]);
  assert.ok('rows' in prepared);
  assert.deepEqual(
    prepared.rows.map((r) => [r.id, r.ord, r.chunk.length]),
    [
      ['a', 0, 4096],
      ['a', 1, 904],
    ],
  );
  assert.deepEqual(prepared.chunks.get('e'), []);
});

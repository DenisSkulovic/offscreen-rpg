import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHUNK_MAX_CP,
  chunkBounds,
  chunkTexts,
  prepareBody,
} from '../../src/bodies.js';
import { prepareBatch } from '../../src/documents/changes.js';
import { pathSetCollision, pathViolation } from '../../src/documents/path.js';
import { sliceUtf16 } from '../../src/editions/range.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const create = (path: string, body = 'x') => ({
  kind: 'create',
  path,
  title: 'T',
  mediaType: 'text/markdown',
  body,
});
const batch = (changes: unknown[]) => ({
  collectionId: uuid,
  operationId: uuid,
  changes,
});

test('valid paths pass and the envelope rules each reject', () => {
  assert.equal(pathViolation('a/b/c.md'), undefined);
  assert.equal(pathViolation('Ünï/ça.md'), undefined);
  const bad: [string, string][] = [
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
    ['a\u0085b', 'forbidden-character'],
    ['x/'.repeat(16) + 'y', 'too-many-segments'],
    ['a'.repeat(321), 'too-long'],
    ['\ud800', 'ill-formed'],
  ];
  for (const [path, reason] of bad) {
    assert.equal(pathViolation(path), reason, JSON.stringify(path));
  }
  assert.equal(pathViolation('x/'.repeat(15) + 'y'), undefined);
  // 161 astral characters are 322 UTF-16 units; 300 two-byte characters fit.
  assert.equal(pathViolation('😀'.repeat(161)), 'too-long');
  assert.equal(pathViolation('é'.repeat(300)), undefined);
  // 320 three-byte characters are 960 bytes: the 1024-byte bound is implied by the unit bound.
  assert.equal(pathViolation('世'.repeat(320)), undefined);
});

test('a non-NFC path is rejected, never normalized', () => {
  const decomposed = 'é.md';
  assert.equal(pathViolation(decomposed), 'not-nfc');
  assert.equal(pathViolation(decomposed.normalize('NFC')), undefined);
});

test('path sets reject duplicates and file/ancestor collisions but accept swaps', () => {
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

test('bodies: NUL, ill-formed text and the 8 MiB bound are refused, never truncated', () => {
  assert.deepEqual(prepareBody('a\0b'), { kind: 'invalid', reason: 'nul' });
  assert.deepEqual(prepareBody('\ud800'), {
    kind: 'invalid',
    reason: 'ill-formed',
  });
  const atLimit = prepareBody('a'.repeat(8_388_608));
  assert.equal(atLimit.kind, 'ok');
  assert.deepEqual(prepareBody('a'.repeat(8_388_609)), {
    kind: 'invalid',
    reason: 'too-large',
  });
  // 3-byte characters count in bytes, not characters.
  assert.deepEqual(prepareBody('世'.repeat(2_796_203)), {
    kind: 'invalid',
    reason: 'too-large',
  });
});

test('body hashes are the known SHA-256 of the UTF-8 bytes', () => {
  const empty = prepareBody('');
  assert.ok(empty.kind === 'ok');
  assert.equal(
    empty.body.sha256,
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  assert.equal(empty.body.utf8Bytes, 0);
});

test('UTF-16 range math handles astral characters and refuses split pairs', () => {
  const text = 'a😀b'; // UTF-16 length 4
  assert.deepEqual(sliceUtf16(text, 0, 4), { kind: 'ok', text });
  assert.deepEqual(sliceUtf16(text, 1, 3), { kind: 'ok', text: '😀' });
  assert.deepEqual(sliceUtf16(text, 3), { kind: 'ok', text: 'b' });
  assert.deepEqual(sliceUtf16(text, 2, 4), { kind: 'invalid-range' });
  assert.deepEqual(sliceUtf16(text, 0, 2), { kind: 'invalid-range' });
  assert.deepEqual(sliceUtf16(text, 3, 2), { kind: 'invalid-range' });
  assert.deepEqual(sliceUtf16(text, 0, 5), { kind: 'invalid-range' });
  assert.deepEqual(sliceUtf16(text, -1, 2), { kind: 'invalid-range' });
  assert.deepEqual(sliceUtf16(text, 0.5, 2), { kind: 'invalid-range' });
});

const cover = (text: string) => {
  const bounds = chunkBounds(text);
  const total = [...text].length;
  let next = 0;
  for (const bound of bounds) {
    assert.equal(bound.startCp, next);
    assert.ok(bound.endCp > bound.startCp);
    assert.ok(bound.endCp - bound.startCp <= CHUNK_MAX_CP);
    next = bound.endCp;
  }
  assert.equal(next, total);
  return bounds;
};

test('chunkBounds: empty body gives no chunks and short body one', () => {
  assert.deepEqual(chunkBounds(''), []);
  assert.deepEqual(chunkBounds('hello'), [{ startCp: 0, endCp: 5 }]);
  assert.equal(CHUNK_MAX_CP, 4096);
});

test('chunkBounds: ends at the last paragraph break, else line break, else whitespace', () => {
  const paragraph =
    'a'.repeat(100) + '\n\n' + 'b'.repeat(100) + '\n' + 'c'.repeat(5000);
  assert.equal(cover(paragraph)[0]?.endCp, 102);

  const line =
    'a'.repeat(100) + '\n' + 'b'.repeat(100) + ' ' + 'c'.repeat(5000);
  assert.equal(cover(line)[0]?.endCp, 101);

  const space = 'a'.repeat(100) + ' ' + 'b'.repeat(5000);
  assert.equal(cover(space)[0]?.endCp, 101);
});

test('chunkBounds: a paragraph break outranks a later line break', () => {
  const text =
    'a'.repeat(10) + '\n\n' + 'b'.repeat(3000) + '\n' + 'c'.repeat(2000);
  assert.equal(cover(text)[0]?.endCp, 12);
});

test('chunkBounds: a long unbroken line splits at the limit', () => {
  const bounds = cover('x'.repeat(10_000));
  assert.deepEqual(
    bounds.map((b) => b.endCp - b.startCp),
    [4096, 4096, 1808],
  );
});

test('chunkBounds counts astral characters as one code point and is deterministic', () => {
  const text = '😀'.repeat(5000);
  const bounds = cover(text);
  assert.deepEqual(bounds[0], { startCp: 0, endCp: 4096 });
  assert.deepEqual(chunkBounds(text), bounds);
});

test('chunkBounds covers a text with a break exactly at the window edge', () => {
  cover('a'.repeat(4095) + '\n' + 'b'.repeat(10));
  cover('a'.repeat(4095) + '\n\n' + 'b'.repeat(10));
  cover('a'.repeat(4094) + '\n\n' + 'b'.repeat(10));
});

test('batches: one change per document, bounded size, valid paths', () => {
  const ok = prepareBatch(batch([create('a.md'), create('b.md')]));
  assert.equal(ok.kind, 'ok');
  const twice = prepareBatch(
    batch([
      { kind: 'remove', documentId: uuid, expectedVersionId: uuid },
      { kind: 'rename', documentId: uuid, expectedVersionId: uuid, path: 'z' },
    ]),
  );
  assert.equal(twice.kind, 'invalid-input');
  assert.equal(prepareBatch(batch([create('a/../b')])).kind, 'invalid-input');
  assert.equal(
    prepareBatch(batch([create('a.md', 'a\0')])).kind,
    'invalid-input',
  );
  assert.equal(prepareBatch(batch([])).kind, 'invalid-input');
  assert.equal(
    prepareBatch(batch(Array.from({ length: 257 }, (_, i) => create(`f${i}`))))
      .kind,
    'invalid-input',
  );
});

test('the batch digest input holds body hashes, not bodies, and is stable across retries', () => {
  const first = prepareBatch(batch([create('a.md', 'secret body')]));
  const second = prepareBatch(batch([create('a.md', 'secret body')]));
  assert.ok(first.kind === 'ok' && second.kind === 'ok');
  assert.ok(!JSON.stringify(first.batch.digestInput).includes('secret body'));
  assert.deepEqual(first.batch.digestInput, second.batch.digestInput);
});

test('chunkTexts cuts by code points exactly as substr would', () => {
  const text = `${'😀'.repeat(3000)}\n\n${'é'.repeat(3000)}`;
  const bounds = chunkBounds(text);
  const texts = chunkTexts(text, bounds);
  assert.equal(texts.join(''), text);
  const points = [...text];
  bounds.forEach((bound, index) => {
    assert.equal(
      texts[index],
      points.slice(bound.startCp, bound.endCp).join(''),
    );
  });
});

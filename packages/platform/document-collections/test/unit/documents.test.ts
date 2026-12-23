import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { lockedRoot } from '../fixtures/statements.js';

import { MAX_TEXT_BYTES } from '@offscreen/text-versioning';
import { MAX_BODY_BYTES } from '../../src/db/index.js';
import { prepareBatch } from '../../src/writing/editions/batch.rules.js';
import { pathSetCollision } from '../../src/index.js';
import {
  CHUNK_MAX_CP,
  chunkBounds,
  chunkTexts,
  prepareBody,
} from '../../src/texts/body.rules.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };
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

/** Asserts the batch is refused as invalid-input before any statement, a BEGIN included. */
async function refused(input: unknown, label: string) {
  const { db, statements } = scriptedDatabase();
  const { kind } = await createDocumentCollectionServices().writing.applyBatch(
    db,
    alice,
    input,
  );
  assert.equal(kind, 'invalid-input', label);
  assert.deepEqual(statements, [], label);
}

/** Asserts the batch passes validation and reaches the collection, which is not there. */
async function admitted(input: unknown, label: string) {
  const { db } = scriptedDatabase([lockedRoot(uuid, [])]);
  const { kind } = await createDocumentCollectionServices().writing.applyBatch(
    db,
    alice,
    input,
  );
  assert.equal(kind, 'not-available', label);
}

test('DC-17 DC-86 an invalid or non-NFC path is invalid-input before any transaction, never normalized; valid paths are admitted', async () => {
  for (const path of [
    '',
    '/a',
    'a/',
    'a//b',
    'a/./b',
    'a/../b',
    'a\\b',
    'a:b',
    'a\0b',
    'a\tb',
    'a\u0085b',
    'x/'.repeat(16) + 'y', // 17 segments
    'a'.repeat(321), // 321 UTF-16 units
    '😀'.repeat(161), // 322 UTF-16 units
    '\ud800',
    'e\u0301.md', // decomposed: not NFC
  ]) {
    await refused(batch([create(path)]), JSON.stringify(path));
  }
  for (const path of [
    'a/b/c.md',
    'Ünï/ça.md',
    'e\u0301.md'.normalize('NFC'),
    'x/'.repeat(15) + 'y', // 16 segments
    'é'.repeat(300),
    '世'.repeat(320), // 960 UTF-8 bytes
  ]) {
    await admitted(batch([create(path)]), JSON.stringify(path));
  }
});

test('DC-18 the final path set refuses duplicates and a path that is the folder of another, and accepts a swap', () => {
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

test('DC-19 DC-84 an ill-formed body or one over 8 MiB of UTF-8 is invalid-input; 8 MiB is admitted, never truncated', async () => {
  await refused(batch([create('a', 'ok\ud800')]), 'lone surrogate');
  await admitted(batch([create('a', 'a'.repeat(8_388_608))]), 'at the limit');
  await refused(batch([create('a', 'a'.repeat(8_388_609))]), 'one byte over');
  // 3-byte characters count in bytes, not characters.
  await refused(batch([create('a', '世'.repeat(2_796_203))]), '3-byte over');
  await admitted(
    batch([create('a', '\uFEFFline\r\nlast\r\n')]),
    'BOM and CRLF',
  );
});

test('TV-20 every body the collection admits is within the codec text limit', () => {
  assert.ok(MAX_TEXT_BYTES - MAX_BODY_BYTES >= 0);
});

test('bodies containing NUL are refused', async () => {
  // Not stated by DC-19, which admits every well-formed body; PostgreSQL text cannot hold NUL.
  await refused(batch([create('a', 'a\0b')]), 'NUL body');
});

test('DC-27 DC-85 two changes to one document, an empty batch or more than 256 changes is invalid-input', async () => {
  await admitted(batch([create('a.md'), create('b.md')]), 'two creates');
  await refused(
    batch([
      { kind: 'remove', documentId: uuid, expectedVersionId: uuid },
      { kind: 'rename', documentId: uuid, expectedVersionId: uuid, path: 'z' },
    ]),
    'two changes to one document',
  );
  await refused(batch([]), 'empty');
  await admitted(
    batch(Array.from({ length: 256 }, (_, i) => create(`f${String(i)}`))),
    '256 changes',
  );
  await refused(
    batch(Array.from({ length: 257 }, (_, i) => create(`f${String(i)}`))),
    '257 changes',
  );
  const half = 'a'.repeat(4 * 1024 * 1024);
  await refused(
    batch([create('a', half), create('b', `${half}a`)]),
    'bodies over 8 MiB together',
  );
});

test('DC-86 a title over 200 characters, a media type over 255, more than 32 labels or a label over 64 is invalid-input', async () => {
  const withFields = (fields: object) =>
    batch([{ ...create('a.md'), ...fields }]);
  await admitted(
    withFields({
      title: 't'.repeat(200),
      mediaType: 'm'.repeat(255),
      labels: Array.from({ length: 32 }, () => 'l'.repeat(64)),
    }),
    'at every limit',
  );
  for (const [label, fields] of [
    ['title', { title: 't'.repeat(201) }],
    ['media type', { mediaType: 'm'.repeat(256) }],
    ['label count', { labels: Array.from({ length: 33 }, () => 'l') }],
    ['label length', { labels: ['l'.repeat(65)] }],
  ] as const) {
    await refused(withFields(fields), label);
  }
});

test('DC-83 a refusal names fields and rules, never document text', async () => {
  const result = await createDocumentCollectionServices().writing.applyBatch(
    scriptedDatabase().db,
    alice,
    batch([create('a', 'secret-body\ud800'), create('a/../b', 'secret-two')]),
  );
  assert.equal(result.kind, 'invalid-input');
  assert.doesNotMatch(JSON.stringify(result), /secret/);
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

const cover = (text: string) => {
  const bounds = chunkBounds(text);
  const total = Array.from(text).length;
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
  const points = Array.from(text);
  bounds.forEach((bound, index) => {
    assert.equal(
      texts[index],
      points.slice(bound.startCp, bound.endCp).join(''),
    );
  });
});

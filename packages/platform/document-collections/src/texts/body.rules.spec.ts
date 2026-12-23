import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_TEXT_BYTES } from '@offscreen/text-versioning';
import { MAX_BODY_BYTES } from '../db/index.js';
import {
  CHUNK_MAX_CP,
  chunkBounds,
  chunkTexts,
  prepareBody,
} from './body.rules.js';

test('DC-19 DC-84 an ill-formed, NUL or over 8 MiB body is refused; 8 MiB is admitted, never truncated', () => {
  const reason = (text: string) => {
    const checked = prepareBody(text);
    return checked.kind === 'ok' ? 'ok' : checked.reason;
  };
  assert.equal(reason('ok\ud800'), 'ill-formed');
  // Not stated by DC-19, which admits every well-formed body; PostgreSQL text cannot hold NUL.
  assert.equal(reason('a\0b'), 'nul');
  assert.equal(reason('a'.repeat(8_388_608)), 'ok');
  assert.equal(reason('a'.repeat(8_388_609)), 'too-large');
  // 3-byte characters count in bytes, not characters.
  assert.equal(reason('世'.repeat(2_796_203)), 'too-large');
});

test('DC-19 a body keeps its BOM, CRLF and final newline, and is measured in UTF-8 bytes', () => {
  const text = '\uFEFFline\r\nlast\r\n';
  const checked = prepareBody(text);
  assert.ok(checked.kind === 'ok');
  assert.equal(checked.body.text, text);
  assert.equal(checked.body.utf8Bytes, 15);
});

test('TV-20 every body the collection admits is within the codec text limit', () => {
  assert.ok(MAX_TEXT_BYTES - MAX_BODY_BYTES >= 0);
});

test('DC-67 body hashes are the known SHA-256 of the UTF-8 bytes', () => {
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

test('DC-50 chunkBounds: empty body gives no chunks and short body one', () => {
  assert.deepEqual(chunkBounds(''), []);
  assert.deepEqual(chunkBounds('hello'), [{ startCp: 0, endCp: 5 }]);
  assert.equal(CHUNK_MAX_CP, 4096);
});

test('DC-50 chunkBounds: ends at the last paragraph break, else line break, else whitespace', () => {
  const paragraph =
    'a'.repeat(100) + '\n\n' + 'b'.repeat(100) + '\n' + 'c'.repeat(5000);
  assert.equal(cover(paragraph)[0]?.endCp, 102);

  const line =
    'a'.repeat(100) + '\n' + 'b'.repeat(100) + ' ' + 'c'.repeat(5000);
  assert.equal(cover(line)[0]?.endCp, 101);

  const space = 'a'.repeat(100) + ' ' + 'b'.repeat(5000);
  assert.equal(cover(space)[0]?.endCp, 101);
});

test('DC-50 chunkBounds: a paragraph break outranks a later line break', () => {
  const text =
    'a'.repeat(10) + '\n\n' + 'b'.repeat(3000) + '\n' + 'c'.repeat(2000);
  assert.equal(cover(text)[0]?.endCp, 12);
});

test('DC-50 chunkBounds: a long unbroken line splits at the limit', () => {
  const bounds = cover('x'.repeat(10_000));
  assert.deepEqual(
    bounds.map((b) => b.endCp - b.startCp),
    [4096, 4096, 1808],
  );
});

test('DC-50 chunkBounds counts astral characters as one code point and is deterministic', () => {
  const text = '😀'.repeat(5000);
  const bounds = cover(text);
  assert.deepEqual(bounds[0], { startCp: 0, endCp: 4096 });
  assert.deepEqual(chunkBounds(text), bounds);
});

test('DC-50 chunkBounds covers a text with a break exactly at the window edge', () => {
  cover('a'.repeat(4095) + '\n' + 'b'.repeat(10));
  cover('a'.repeat(4095) + '\n\n' + 'b'.repeat(10));
  cover('a'.repeat(4094) + '\n\n' + 'b'.repeat(10));
});

test('DC-50 chunkTexts cuts by code points exactly as substr would', () => {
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

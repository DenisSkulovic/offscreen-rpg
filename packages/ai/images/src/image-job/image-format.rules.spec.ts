import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { jpeg, png } from '../../test/fixtures/images.js';
import { validateImage } from './image-format.rules.js';

const expected = { width: 640, height: 480 };
const read = (bytes: Uint8Array, type: string | null = 'image/jpeg') =>
  validateImage(bytes, type, expected);
/** SOI, then the given segments. */
const jpegOf = (...bytes: number[]) => new Uint8Array([0xff, 0xd8, ...bytes]);
/** A start-of-frame segment of 640 by 480, cut to the fields read. */
const frame = (marker: number) => [
  0xff,
  marker,
  0x00,
  0x07,
  0x08,
  0x01,
  0xe0,
  0x02,
  0x80,
];
const lead = [0xff, 0xff];

test('PIX-14 a valid JPEG is acquired with its bytes, digest, type and dimensions', () => {
  const bytes = jpeg(640, 480);
  assert.deepEqual(read(bytes), {
    kind: 'acquired',
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    contentType: 'image/jpeg',
    width: 640,
    height: 480,
  });
});

test('PIX-14 a valid PNG is acquired, its type read without case or parameters', () => {
  const outcome = read(png(640, 480), ' Image/PNG ; charset=binary');
  assert.ok(outcome.kind === 'acquired');
  assert.equal(outcome.contentType, 'image/png');
  assert.equal(outcome.width, 640);
  assert.equal(outcome.height, 480);
});

test('PIX-14 a wrong type or signature is invalid', () => {
  for (const [bytes, type, reason] of [
    [jpeg(640, 480), 'text/html', 'type'],
    [jpeg(640, 480), 'image/gif', 'type'],
    [jpeg(640, 480), null, 'type'],
    [png(640, 480), 'image/jpeg', 'signature'],
    [jpeg(640, 480), 'image/png', 'signature'],
    [new Uint8Array([1, 2, 3]), 'image/png', 'signature'],
    [new Uint8Array([0xff, 0xd8]), 'image/jpeg', 'signature'],
  ] as const) {
    assert.deepEqual(read(bytes, type), { kind: 'invalid', reason });
  }
});

test('PIX-14 dimensions other than the expected ones are invalid', () => {
  for (const [bytes, type] of [
    [jpeg(512, 480), 'image/jpeg'],
    [jpeg(640, 481), 'image/jpeg'],
    [png(641, 480), 'image/png'],
    [png(640, 481), 'image/png'],
  ] as const) {
    assert.deepEqual(read(bytes, type), {
      kind: 'invalid',
      reason: 'dimensions',
    });
  }
});

test('PIX-14 a PNG without a whole first IHDR chunk has no dimensions', () => {
  const renamed = png(640, 480);
  renamed[12] = 0x58;
  for (const bytes of [png(640, 480).subarray(0, 23), renamed]) {
    assert.deepEqual(read(bytes, 'image/png'), {
      kind: 'invalid',
      reason: 'dimensions',
    });
  }
  assert.equal(
    read(png(640, 480).subarray(0, 24), 'image/png').kind,
    'acquired',
  );
});

test('PIX-14 a JPEG is read up to its first start-of-frame marker, past fill bytes and other segments', () => {
  for (const marker of [0xc0, 0xc2, 0xcf]) {
    assert.equal(read(jpegOf(...lead, ...frame(marker))).kind, 'acquired');
  }
  // DHT, JPG and DAC sit in the start-of-frame range and are skipped.
  for (const skipped of [0xc4, 0xc8, 0xcc, 0xbf, 0xd0]) {
    const segment = [0xff, skipped, 0x00, 0x03, 0x00];
    assert.equal(
      read(jpegOf(...segment, ...frame(0xc0))).kind,
      'acquired',
      skipped.toString(16),
    );
  }
});

test('PIX-14 a JPEG with no reachable start-of-frame has no dimensions', () => {
  for (const bytes of [
    jpegOf(0xff, 0xd9),
    jpegOf(0xff, 0xd9, ...frame(0xc0)),
    jpegOf(0xff, 0xda, 0x00, 0x02, ...frame(0xc0)),
    jpegOf(0xff, 0xe0, 0x00, 0x02, 0x00, ...frame(0xc0)),
    jpegOf(...frame(0xc0).slice(0, -1)),
    jpegOf(0xff),
  ]) {
    assert.deepEqual(read(bytes), { kind: 'invalid', reason: 'dimensions' });
  }
});

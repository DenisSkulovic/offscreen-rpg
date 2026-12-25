// The codec over the largest texts it accepts: real compression of 8 MiB, too slow for a unit test.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { calculateDigest } from '../../src/encoding/content.rules.js';
import { MAX_TEXT_BYTES } from '../../src/encoding/frame.types.js';
import { createTextEncoding } from '../../src/text-encoding.module.js';

const encoding = createTextEncoding();

test('TV-22 8 MiB high-entropy text with a small edit still gives a small delta', async () => {
  // Random base64url tokens: the match tables must index the whole dictionary.
  const base = randomBytes(MAX_TEXT_BYTES * 0.75)
    .toString('base64url')
    .replace(/(.{7})./gu, '$1 ')
    .slice(0, -16);
  const text = base.slice(0, 4_000_000) + ' EDITED ' + base.slice(4_000_000);
  const delta = await encoding.encodeDelta(text, base);
  assert.ok(
    delta.payload.length < 65_536,
    `delta ${String(delta.payload.length)}`,
  );
  assert.equal(
    await encoding.decodeFrom(base, [delta], calculateDigest(text)),
    text,
  );
});

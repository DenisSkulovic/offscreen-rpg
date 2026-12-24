// The codec over the largest texts it accepts: real compression of 8 MiB, too slow for a unit test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  MAX_TEXT_BYTES,
  calculateDigest,
  createTextEncoding,
} from '../../dist/index.js';

const encoding = createTextEncoding();
const encodeDelta = (text, baseText) => encoding.encodeDelta(text, baseText);
const decodeFrom = (baseText, frames, digest) =>
  encoding.decodeFrom(baseText, frames, digest);

test('TV-22 8 MiB high-entropy text with a small edit still gives a small delta', async () => {
  // Random base64url tokens: the match tables must index the whole dictionary.
  const base = randomBytes(MAX_TEXT_BYTES * 0.75)
    .toString('base64url')
    .replace(/(.{7})./gu, '$1 ')
    .slice(0, -16);
  const text = base.slice(0, 4_000_000) + ' EDITED ' + base.slice(4_000_000);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 65536, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], calculateDigest(text)), text);
});

// The codec over the largest texts it accepts: real compression of 8 MiB, too slow for a unit test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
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

const prose = (n, seed = 1) => {
  let s = seed,
    out = '';
  while (out.length < n) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out += `word${s % 5000} `;
  }
  return out.slice(0, n);
};

test('TV-20 TV-22 8 MiB text with a 200-character edit gives a delta under 4 KiB', async () => {
  const base = prose(MAX_TEXT_BYTES);
  const text =
    base.slice(0, 4_000_000) + 'E'.repeat(200) + base.slice(4_000_200);
  assert.equal(Buffer.byteLength(text), MAX_TEXT_BYTES);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 4096, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], calculateDigest(text)), text);
});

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

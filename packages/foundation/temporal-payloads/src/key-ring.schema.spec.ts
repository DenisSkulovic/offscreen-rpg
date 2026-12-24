import assert from 'node:assert/strict';
import { test } from 'vitest';
import { keyRingSchema } from './key-ring.schema.js';

// Bytes whose base64url form uses both characters that differ from base64.
const bytes = Buffer.alloc(32, Buffer.from([0xfb, 0xff, 0xbf]));
const encoded = bytes.toString('base64url');
const entry = { id: 'a', key: encoded };

test('TP-1 the variable holds a current key and previous keys, each an id and base64url key bytes', () => {
  assert.deepEqual(
    keyRingSchema.parse({
      current: entry,
      previous: [{ id: 'b', key: encoded }],
    }),
    {
      current: { id: 'a', key: bytes },
      previous: [{ id: 'b', key: bytes }],
    },
  );
  assert.deepEqual(keyRingSchema.parse({ current: entry }).previous, []);
});

test('TP-2 anything but the documented shape is refused', () => {
  for (const value of [
    {},
    { previous: [entry] },
    { current: { key: encoded } },
    { current: { id: 'a' } },
    { current: { id: 1, key: encoded } },
    { current: entry, extra: true },
    { current: { ...entry, extra: true } },
    { current: entry, previous: [{ ...entry, extra: true }] },
    { current: entry, previous: entry },
    { current: { id: 'a', key: bytes.toString('base64') } },
    { current: { id: 'a', key: `${encoded}!` } },
  ]) {
    assert.equal(keyRingSchema.safeParse(value).success, false);
  }
});

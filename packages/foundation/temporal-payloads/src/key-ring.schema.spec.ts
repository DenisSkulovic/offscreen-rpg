import { expect, test } from 'vitest';

import { keyRingSchema } from './key-ring.schema.js';

// Bytes whose base64url form uses both characters that differ from base64.
const BYTES = Buffer.alloc(32, Buffer.from([0xfb, 0xff, 0xbf]));
const ENCODED = BYTES.toString('base64url');
const ENTRY = { id: 'a', key: ENCODED };

test('TP-1 the variable holds a current key and previous keys, each an id and base64url key bytes', () => {
  const parsed = keyRingSchema.parse({
    current: ENTRY,
    previous: [{ id: 'b', key: ENCODED }],
  });

  expect(parsed).toStrictEqual({
    current: { id: 'a', key: BYTES },
    previous: [{ id: 'b', key: BYTES }],
  });
});

test('TP-1 the variable may leave the previous keys out', () => {
  const parsed = keyRingSchema.parse({ current: ENTRY });

  expect(parsed.previous).toStrictEqual([]);
});

test.each([
  { shape: 'nothing', value: {} },
  { shape: 'no current key', value: { previous: [ENTRY] } },
  { shape: 'a key without an id', value: { current: { key: ENCODED } } },
  { shape: 'an id without a key', value: { current: { id: 'a' } } },
  { shape: 'a number for an id', value: { current: { ...ENTRY, id: 1 } } },
  { shape: 'an unknown field', value: { current: ENTRY, extra: true } },
  {
    shape: 'an unknown field in a key',
    value: { current: { ...ENTRY, extra: true } },
  },
  {
    shape: 'an unknown field in a previous key',
    value: { current: ENTRY, previous: [{ ...ENTRY, extra: true }] },
  },
  {
    shape: 'previous keys that are no list',
    value: { current: ENTRY, previous: ENTRY },
  },
  {
    shape: 'a key in padded base64',
    value: { current: { id: 'a', key: BYTES.toString('base64') } },
  },
  {
    shape: 'a key with a stray character',
    value: { current: { id: 'a', key: `${ENCODED}!` } },
  },
])('TP-2 a variable of $shape is refused', ({ value }) => {
  const parsed = keyRingSchema.safeParse(value);

  expect(parsed.success).toBe(false);
});

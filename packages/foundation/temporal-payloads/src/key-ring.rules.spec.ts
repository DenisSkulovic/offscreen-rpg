import { expect, test } from 'vitest';

import { KeyRing, readKeyRing } from './key-ring.rules.js';

const KEY_A = Buffer.alloc(32, 0xfb);
const KEY_B = Buffer.alloc(32, 0x3c);
const SECRET = KEY_A.toString('base64url');
const INVALID = 'Invalid payload key configuration: PAYLOAD_CODEC_KEYS';
const BAD_ID = 'Key id must be 1-64 characters of [A-Za-z0-9._-]';

function makeVariable(ring: unknown) {
  return { PAYLOAD_CODEC_KEYS: JSON.stringify(ring) };
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

test('TP-1 readKeyRing returns the current and previous keys of PAYLOAD_CODEC_KEYS', () => {
  const variable = makeVariable({
    current: { id: 'b', key: KEY_B.toString('base64url') },
    previous: [{ id: 'a', key: SECRET }],
  });

  const ring = readKeyRing(variable);

  expect(ring.current).toStrictEqual({ id: 'b', key: KEY_B });
  expect(ring.find('a')?.key).toStrictEqual(KEY_A);
  expect(ring.find('b')?.key).toStrictEqual(KEY_B);
  expect(ring.find('c')).toBeUndefined();
});

test('TP-1 a variable without previous keys gives a ring with none', () => {
  const variable = makeVariable({ current: { id: 'a', key: SECRET } });

  const ring = readKeyRing(variable);

  expect(ring.previous).toStrictEqual([]);
});

// Parse errors quote their input, which is key material: the error is its message and no cause.
test.each([
  { variable: 'missing', env: {} },
  {
    variable: 'cut off',
    env: { PAYLOAD_CODEC_KEYS: `{"current":{"id":"a","key":"${SECRET}"` },
  },
  {
    variable: 'holding a short key',
    env: makeVariable({
      current: { id: 'a', key: KEY_A.subarray(0, 31).toString('base64url') },
    }),
  },
  {
    variable: 'holding a bad id',
    env: makeVariable({ current: { id: 'a/b', key: SECRET } }),
  },
  {
    variable: 'holding one id twice',
    env: makeVariable({
      current: { id: 'a', key: SECRET },
      previous: [{ id: 'a', key: SECRET }],
    }),
  },
  {
    variable: 'holding an unknown field',
    env: makeVariable({ current: { id: 'a', key: SECRET }, extra: SECRET }),
  },
  {
    variable: 'holding a key that is not base64url',
    env: makeVariable({ current: { id: 'a', key: `${SECRET}!` } }),
  },
])(
  'TP-2 a $variable PAYLOAD_CODEC_KEYS is refused by name, without its value',
  ({ env }) => {
    const error = thrownBy(() => readKeyRing(env));

    expect(error).toStrictEqual(new Error(INVALID));
  },
);

test.each([
  {
    fault: 'an empty id',
    current: { id: '', key: KEY_A },
    previous: [],
    message: BAD_ID,
  },
  {
    fault: 'an id of 65 characters',
    current: { id: 'x'.repeat(65), key: KEY_A },
    previous: [],
    message: BAD_ID,
  },
  {
    fault: 'an id with a space',
    current: { id: 'a b', key: KEY_A },
    previous: [],
    message: BAD_ID,
  },
  {
    fault: 'an id with a slash',
    current: { id: 'a/b', key: KEY_A },
    previous: [],
    message: BAD_ID,
  },
  {
    fault: 'an id with a line break',
    current: { id: 'a\n', key: KEY_A },
    previous: [],
    message: BAD_ID,
  },
  {
    fault: 'a bad previous id',
    current: { id: 'a', key: KEY_A },
    previous: [{ id: 'a b', key: KEY_B }],
    message: BAD_ID,
  },
  {
    fault: 'a key of 16 bytes',
    current: { id: 'a', key: KEY_A.subarray(0, 16) },
    previous: [],
    message: 'Key a must be 32 bytes',
  },
  {
    fault: 'a key of 31 bytes',
    current: { id: 'a', key: KEY_A.subarray(0, 31) },
    previous: [],
    message: 'Key a must be 32 bytes',
  },
  {
    fault: 'a key of 33 bytes',
    current: { id: 'a', key: Buffer.concat([KEY_A, Buffer.alloc(1)]) },
    previous: [],
    message: 'Key a must be 32 bytes',
  },
  {
    fault: 'a previous key with the current id',
    current: { id: 'a', key: KEY_A },
    previous: [{ id: 'a', key: KEY_B }],
    message: 'Duplicate key id a',
  },
  {
    fault: 'two previous keys with one id',
    current: { id: 'b', key: KEY_B },
    previous: [
      { id: 'a', key: KEY_A },
      { id: 'a', key: KEY_A },
    ],
    message: 'Duplicate key id a',
  },
])(
  'TP-3 TP-25 KeyRing refuses $fault, without key bytes',
  ({ current, previous, message }) => {
    const error = thrownBy(() => new KeyRing({ current, previous }));

    expect(error).toStrictEqual(new Error(message));
  },
);

test.each([{ id: 'a' }, { id: 'A-z.0_9' }, { id: 'x'.repeat(64) }])(
  'TP-3 KeyRing accepts the id "$id"',
  ({ id }) => {
    const ring = new KeyRing({ current: { id, key: KEY_A } });

    expect(ring.find(id)?.key).toBe(KEY_A);
  },
);

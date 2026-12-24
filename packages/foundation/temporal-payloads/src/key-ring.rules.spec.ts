import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'vitest';
import { KeyRing, readKeyRing } from './key-ring.rules.js';

const keyA = randomBytes(32);
const keyB = randomBytes(32);
const variable = (ring: unknown) => ({
  PAYLOAD_CODEC_KEYS: JSON.stringify(ring),
});

test('TP-1 readKeyRing returns the current and previous keys of PAYLOAD_CODEC_KEYS', () => {
  const ring = readKeyRing(
    variable({
      current: { id: 'b', key: keyB.toString('base64url') },
      previous: [{ id: 'a', key: keyA.toString('base64url') }],
    }),
  );
  assert.equal(ring.current.id, 'b');
  assert.deepEqual(ring.current.key, keyB);
  assert.deepEqual(ring.find('a')?.key, keyA);
  assert.deepEqual(ring.find('b')?.key, keyB);
  assert.equal(ring.find('c'), undefined);
  const single = readKeyRing(
    variable({ current: { id: 'a', key: keyA.toString('base64url') } }),
  );
  assert.deepEqual(single.previous, []);
});

test('TP-2 an invalid PAYLOAD_CODEC_KEYS is refused by name, without its value', () => {
  const secret = keyA.toString('base64url');
  const invalid: Record<string, string | undefined>[] = [
    {},
    { PAYLOAD_CODEC_KEYS: `{"current":{"id":"a","key":"${secret}"` },
    variable({
      current: { id: 'a', key: keyA.subarray(0, 31).toString('base64url') },
    }),
    variable({ current: { id: 'a/b', key: secret } }),
    variable({
      current: { id: 'a', key: secret },
      previous: [{ id: 'a', key: secret }],
    }),
    variable({ current: { id: 'a', key: secret }, extra: secret }),
    variable({ current: { id: 'a', key: `${secret}!` } }),
  ];
  for (const env of invalid) {
    assert.throws(
      () => readKeyRing(env),
      (error: Error) =>
        error.message ===
          'Invalid payload key configuration: PAYLOAD_CODEC_KEYS' &&
        // Parse errors quote their input, which is key material.
        error.cause === undefined &&
        !error.message.includes(secret.slice(0, 16)),
    );
  }
});

/** Refused for the named reason, without key bytes. */
const refusal = (reason: RegExp) => (error: Error) =>
  reason.test(error.message) &&
  !error.message.includes(keyA.toString('hex').slice(0, 16)) &&
  !error.message.includes(keyA.toString('base64url').slice(0, 16));

test('TP-3 KeyRing refuses a bad id, a wrong key length and a duplicate id, without key bytes', () => {
  const badId = refusal(/^Key id must be 1-64 characters/);
  for (const id of ['', 'x'.repeat(65), 'a b', 'a/b', 'a\n']) {
    assert.throws(() => new KeyRing({ current: { id, key: keyA } }), badId);
  }
  assert.throws(
    () =>
      new KeyRing({
        current: { id: 'a', key: keyA },
        previous: [{ id: 'a b', key: keyB }],
      }),
    badId,
  );
  for (const key of [
    keyA.subarray(0, 16),
    keyA.subarray(0, 31),
    Buffer.concat([keyA, Buffer.alloc(1)]),
  ]) {
    assert.throws(
      () => new KeyRing({ current: { id: 'a', key } }),
      refusal(/must be 32 bytes$/),
    );
  }
  const duplicate = refusal(/^Duplicate key id a$/);
  assert.throws(
    () =>
      new KeyRing({
        current: { id: 'a', key: keyA },
        previous: [{ id: 'a', key: keyB }],
      }),
    duplicate,
  );
  assert.throws(
    () =>
      new KeyRing({
        current: { id: 'b', key: keyB },
        previous: [
          { id: 'a', key: keyA },
          { id: 'a', key: keyA },
        ],
      }),
    duplicate,
  );
});

test('TP-3 KeyRing accepts an id of 1 and of 64 allowed characters', () => {
  for (const id of ['a', 'A-z.0_9', 'x'.repeat(64)]) {
    assert.equal(
      new KeyRing({ current: { id, key: keyA } }).find(id)?.key,
      keyA,
    );
  }
});

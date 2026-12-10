import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { KeyRing, readKeyRing } from '../../dist/index.js';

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
        error.message.includes('PAYLOAD_CODEC_KEYS') &&
        !error.message.includes(secret.slice(0, 16)),
    );
  }
});

test('TP-3 KeyRing refuses a bad id, a wrong key length and a duplicate id, without key bytes', () => {
  const bad = [
    { current: { id: '', key: keyA } },
    { current: { id: 'x'.repeat(65), key: keyA } },
    { current: { id: 'a b', key: keyA } },
    { current: { id: 'a', key: keyA.subarray(0, 16) } },
    { current: { id: 'a', key: keyA }, previous: [{ id: 'a', key: keyB }] },
  ];
  for (const ring of bad) {
    assert.throws(
      () => new KeyRing(ring),
      (error: Error) =>
        !error.message.includes(keyA.toString('hex').slice(0, 16)) &&
        !error.message.includes(keyA.toString('base64url').slice(0, 16)),
    );
  }
  assert.doesNotThrow(
    () => new KeyRing({ current: { id: 'A-z.0_9', key: keyA } }),
  );
});

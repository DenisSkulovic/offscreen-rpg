import assert from 'node:assert/strict';
import { createDecipheriv } from 'node:crypto';
import { test } from 'vitest';
import type { Payload } from '@temporalio/common';
import { EncryptionCodec } from './encryption.codec.js';
import { KeyRing } from './key-ring.rules.js';
import { decodeError } from '../test/fixtures/decode-error.js';
import { must } from '../test/fixtures/must.js';
import {
  canary,
  keyA,
  keyB,
  PayloadMessage,
  sealByHand,
  serialize,
  sized,
  small,
  text,
} from '../test/fixtures/payloads.js';

const codec = (ring = new KeyRing({ current: keyA })) =>
  new EncryptionCodec(ring);
const unusable = decodeError('unknown key or malformed payload');
const forged = decodeError('authentication failed');

test('TP-4 encoding encrypts with AES-256-GCM under the current key, a fresh nonce and the key id authenticated', async () => {
  const [first, second] = await codec(
    new KeyRing({ current: keyB, previous: [keyA] }),
  ).encode([small(), small()]);
  for (const encoded of [must(first), must(second)]) {
    assert.equal(text(encoded.metadata?.encoding), 'binary/encrypted');
    assert.equal(text(encoded.metadata?.['encryption-key-id']), 'key-b');
    assert.ok(!Buffer.from(serialize(encoded)).includes(canary));
    const data = Buffer.from(must(encoded.data));
    const decipher = createDecipheriv(
      'aes-256-gcm',
      keyB.key,
      data.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from('key-b'));
    decipher.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([
      decipher.update(data.subarray(12, data.length - 16)),
      decipher.final(),
    ]);
    assert.deepEqual(
      PayloadMessage.decode(plain),
      PayloadMessage.decode(serialize(small())),
    );
  }
  assert.notDeepEqual(must(first).data, must(second).data);
  assert.notDeepEqual(
    Buffer.from(must(must(first).data)).subarray(0, 12),
    Buffer.from(must(must(second).data)).subarray(0, 12),
  );
});

test('TP-5 decoding returns the exact payload under the current or a previous key', async () => {
  const [old] = await codec(new KeyRing({ current: keyA })).encode([small()]);
  const rotated = codec(new KeyRing({ current: keyB, previous: [keyA] }));
  const [fresh] = await rotated.encode([small()]);
  for (const encoded of [must(old), must(fresh)]) {
    const [decoded] = await rotated.decode([encoded]);
    assert.deepEqual(serialize(must(decoded)), serialize(small()));
  }
});

test('TP-5 several payloads decode each to itself, in order', async () => {
  const originals = [small(), sized(20), sized(30)];
  const encoded = await codec().encode(originals);
  const decoded = await codec().decode(encoded);
  assert.deepEqual(decoded.map(serialize), originals.map(serialize));
});

test('TP-6 an unknown key, altered bytes or an altered key id fail with a sanitized non-retryable PayloadDecodeError', async () => {
  const both = codec(new KeyRing({ current: keyA, previous: [keyB] }));
  const [encoded] = await both.encode([small()]);
  const flipped = Buffer.from(must(must(encoded).data));
  flipped[20] = must(flipped[20]) ^ 1;
  const altered: Payload[] = [
    { ...must(encoded), data: flipped },
    {
      ...must(encoded),
      metadata: {
        ...must(encoded).metadata,
        'encryption-key-id': Buffer.from('key-b'),
      },
    },
    {
      ...must(encoded),
      data: Buffer.from(must(must(encoded).data)).subarray(0, 28),
    },
  ];
  for (const payload of altered) {
    await assert.rejects(both.decode([payload]), forged);
  }
  await assert.rejects(
    codec(new KeyRing({ current: keyB })).decode([must(encoded)]),
    unusable,
  );
});

test('TP-4 TP-6 the key id is authenticated: a relabel to another id of the same key fails', async () => {
  const twin = { id: 'key-twin', key: keyA.key };
  const both = codec(new KeyRing({ current: keyA, previous: [twin] }));
  const [encoded] = await both.encode([small()]);
  await assert.rejects(
    both.decode([
      {
        ...must(encoded),
        metadata: {
          ...must(encoded).metadata,
          'encryption-key-id': Buffer.from('key-twin'),
        },
      },
    ]),
    forged,
  );
});

test('TP-6 encrypted data shorter than a nonce and a tag is refused as malformed, as is no data', async () => {
  const { metadata } = sealByHand(small(), keyA);
  await assert.rejects(
    codec().decode([{ metadata, data: Buffer.alloc(27) }]),
    unusable,
  );
  // Long enough to be read: it is authentication that refuses it.
  await assert.rejects(
    codec().decode([{ metadata, data: Buffer.alloc(28) }]),
    forged,
  );
  await assert.rejects(codec().decode([{ metadata }]), unusable);
});

test('TP-7 a payload not labelled as encrypted passes decoding unchanged', async () => {
  const plain = small();
  assert.deepEqual(await codec().decode([plain]), [plain]);
});

test('TP-6 TP-7 an encrypted payload without a key id fails; a payload without metadata passes unchanged', async () => {
  const sealed = sealByHand(small(), keyA);
  await assert.rejects(
    codec().decode([
      {
        metadata: { encoding: sealed.metadata.encoding },
        data: sealed.data,
      },
    ]),
    unusable,
  );
  const bare = { data: Buffer.from('plain') };
  const [out] = await codec().decode([bare]);
  assert.deepEqual(serialize(must(out)), serialize(bare));
});

test('TP-18 a payload written in the documented format decodes', async () => {
  const original = small();
  const [inline] = await codec(
    new KeyRing({ current: keyB, previous: [keyA] }),
  ).decode([sealByHand(original, keyA)]);
  assert.deepEqual(serialize(must(inline)), serialize(original));
});

import { createDecipheriv } from 'node:crypto';

import { ApplicationFailure } from '@temporalio/common';
import type { Payload } from '@temporalio/common';
import { expect, test } from 'vitest';

import { decodeFailure } from '../test/fixtures/decode-failure.js';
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
import { EncryptionCodec } from './encryption.codec.js';
import { KeyRing } from './key-ring.rules.js';

const UNUSABLE = decodeFailure('unknown key or malformed payload');
const FORGED = decodeFailure('authentication failed');
const UNENCRYPTED = decodeFailure('payload is not encrypted');
const TWIN = { id: 'key-twin', key: keyA.key };
const SEALED = sealByHand(small(), keyA);

function setup(ring = new KeyRing({ current: keyA })) {
  return { encryptionCodec: new EncryptionCodec(ring) };
}

/** Opens an encoded payload exactly as the documented format says, independent of the package. */
function openByHand(encoded: Payload, key: Buffer) {
  const data = Buffer.from(must(encoded.data));
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(text(encoded.metadata?.['encryption-key-id'])));
  decipher.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([
    decipher.update(data.subarray(12, data.length - 16)),
    decipher.final(),
  ]);
  return PayloadMessage.decode(plain);
}

/** A payload encoded under key A, with what the case changes. */
async function makeEncoded(
  change: (data: Buffer) => Partial<Payload>,
): Promise<Payload> {
  const [encoded] = await setup().encryptionCodec.encode([small()]);
  return { ...must(encoded), ...change(Buffer.from(must(must(encoded).data))) };
}

function relabel(keyId: string) {
  return () => ({
    metadata: {
      encoding: Buffer.from('binary/encrypted'),
      'encryption-key-id': Buffer.from(keyId),
    },
  });
}

test('TP-4 TP-26 encoding encrypts with AES-256-GCM under the current key and labels the payload with its id', async () => {
  const ring = new KeyRing({ current: keyB, previous: [keyA] });
  const { encryptionCodec } = setup(ring);

  const encoded = await encryptionCodec.encode([small(), small()]);

  const plain = PayloadMessage.decode(serialize(small()));
  expect(
    encoded.map((payload) => [
      text(payload.metadata?.encoding),
      text(payload.metadata?.['encryption-key-id']),
    ]),
  ).toStrictEqual([
    ['binary/encrypted', 'key-b'],
    ['binary/encrypted', 'key-b'],
  ]);
  expect(encoded.map((payload) => openByHand(payload, keyB.key))).toStrictEqual(
    [plain, plain],
  );
});

test('TP-4 an encoded payload holds no plaintext, and two encodings of the same payload differ in data and nonce', async () => {
  const { encryptionCodec } = setup();

  const encoded = await encryptionCodec.encode([small(), small()]);

  const [first, second] = encoded.map((payload) =>
    Buffer.from(must(payload.data)),
  );
  expect(
    Buffer.concat(encoded.map(serialize)).toString('latin1'),
  ).not.toContain(canary);
  expect(first).not.toStrictEqual(second);
  expect(first?.subarray(0, 12)).not.toStrictEqual(second?.subarray(0, 12));
});

test.each([
  { sealedUnder: 'a previous key', sealer: new KeyRing({ current: keyA }) },
  {
    sealedUnder: 'the current key',
    sealer: new KeyRing({ current: keyB, previous: [keyA] }),
  },
])(
  'TP-5 decoding returns the exact payload sealed under $sealedUnder',
  async ({ sealer }) => {
    const [encoded] = await setup(sealer).encryptionCodec.encode([small()]);
    const rotated = new KeyRing({ current: keyB, previous: [keyA] });
    const { encryptionCodec } = setup(rotated);

    const [decoded] = await encryptionCodec.decode([must(encoded)]);

    expect(serialize(must(decoded))).toStrictEqual(serialize(small()));
  },
);

test('TP-5 several payloads decode each to itself, in order', async () => {
  const { encryptionCodec } = setup();
  const originals = [small(), sized(20), sized(30)];
  const encoded = await encryptionCodec.encode(originals);

  const decoded = await encryptionCodec.decode(encoded);

  expect(decoded.map(serialize)).toStrictEqual(originals.map(serialize));
});

test.each([
  {
    altered: 'a changed byte',
    change: (data: Buffer) => ({
      data: Buffer.from(data.map((byte, at) => (at === 20 ? byte ^ 1 : byte))),
    }),
  },
  { altered: "another key's id", change: relabel('key-b') },
  // The id is authenticated, even where the other id names the same key.
  { altered: 'the id of a twin key', change: relabel('key-twin') },
  {
    altered: 'only a nonce and a tag left',
    change: (data: Buffer) => ({ data: data.subarray(0, 28) }),
  },
])(
  'TP-4 TP-6 TP-26 TP-28 a payload with $altered fails authentication',
  async ({ change }) => {
    const ring = new KeyRing({ current: keyA, previous: [keyB, TWIN] });
    const { encryptionCodec } = setup(ring);
    const payload = await makeEncoded(change);

    const decoded = encryptionCodec.decode([payload]);

    await expect(decoded).rejects.toMatchObject(FORGED);
  },
);

test('TP-6 a payload under a key that is not in the ring fails with a non-retryable ApplicationFailure', async () => {
  const { encryptionCodec } = setup(new KeyRing({ current: keyB }));

  const decoded = encryptionCodec.decode([SEALED]);

  await expect(decoded).rejects.toBeInstanceOf(ApplicationFailure);
  await expect(decoded).rejects.toMatchObject(UNUSABLE);
});

test.each([
  {
    refused: 'data shorter than a nonce and a tag',
    payload: { metadata: SEALED.metadata, data: Buffer.alloc(27) },
    failure: UNUSABLE,
  },
  // Long enough to be read: it is authentication that refuses it.
  {
    refused: 'data of a nonce and a tag',
    payload: { metadata: SEALED.metadata, data: Buffer.alloc(28) },
    failure: FORGED,
  },
  {
    refused: 'no data',
    payload: { metadata: SEALED.metadata },
    failure: UNUSABLE,
  },
  {
    refused: 'no key id',
    payload: {
      metadata: { encoding: SEALED.metadata.encoding },
      data: SEALED.data,
    },
    failure: UNUSABLE,
  },
])(
  'TP-6 an encrypted payload with $refused is refused',
  async ({ payload, failure }) => {
    const { encryptionCodec } = setup();

    const decoded = encryptionCodec.decode([payload]);

    await expect(decoded).rejects.toMatchObject(failure);
  },
);

test.each([
  { refused: 'labelled with another encoding', payload: small() },
  { refused: 'without any metadata', payload: { data: Buffer.from(canary) } },
  {
    refused: 'whose label only starts like the encrypted one',
    payload: {
      metadata: { encoding: Buffer.from(`binary/encrypted-${canary}`) },
      data: SEALED.data,
    },
  },
])(
  'TP-7 TP-28 a payload $refused is refused, by an error that holds none of it',
  async ({ payload }) => {
    const { encryptionCodec } = setup();

    const decoded = encryptionCodec.decode([SEALED, payload]);

    await expect(decoded).rejects.toMatchObject(UNENCRYPTED);
  },
);

test('TP-18 a payload written in the documented format decodes', async () => {
  const ring = new KeyRing({ current: keyB, previous: [keyA] });
  const { encryptionCodec } = setup(ring);

  const [decoded] = await encryptionCodec.decode([SEALED]);

  expect(serialize(must(decoded))).toStrictEqual(serialize(small()));
});

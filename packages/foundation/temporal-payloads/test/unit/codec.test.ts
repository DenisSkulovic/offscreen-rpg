import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { encodeFailure } from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import { defaultPayloadConverter } from '@temporalio/common';
import {
  createDataConverter,
  EncryptionCodec,
  KeyRing,
  PayloadDecodeError,
} from '../../dist/index.js';

const keyA = { id: 'key-a', key: randomBytes(32) };
const keyB = { id: 'key-b', key: randomBytes(32) };
const canary = 'CANARY-7f3a91';
const sample = () => [defaultPayloadConverter.toPayload({ canary })!];

test('round trip hides the plaintext', async () => {
  const codec = new EncryptionCodec(new KeyRing({ current: keyA }));
  const [encrypted] = await codec.encode(sample());
  assert.equal(
    Buffer.from(encrypted!.metadata!['encoding']!).toString(),
    'binary/encrypted',
  );
  assert.ok(!Buffer.from(encrypted!.data!).includes(canary));
  const [plain] = await codec.decode([encrypted!]);
  assert.deepEqual(defaultPayloadConverter.fromPayload(plain!), { canary });
});

test('payloads without the encryption encoding pass through decode', async () => {
  const codec = new EncryptionCodec(new KeyRing({ current: keyA }));
  const [raw] = sample();
  assert.deepEqual(await codec.decode([raw!]), [raw]);
});

test('rotation: encode with B, decode with ring {B, A}; old data decodes with previous key', async () => {
  const [oldData] = await new EncryptionCodec(
    new KeyRing({ current: keyA }),
  ).encode(sample());
  const rotated = new EncryptionCodec(
    new KeyRing({ current: keyB, previous: [keyA] }),
  );
  assert.deepEqual(
    defaultPayloadConverter.fromPayload((await rotated.decode([oldData!]))[0]!),
    { canary },
  );
  const [fresh] = await rotated.encode(sample());
  assert.equal(
    Buffer.from(fresh!.metadata!['encryption-key-id']!).toString(),
    'key-b',
  );
  await assert.rejects(
    new EncryptionCodec(new KeyRing({ current: keyA })).decode([fresh!]),
    PayloadDecodeError,
  );
});

test('a flipped byte and an unknown key id fail with a sanitized non-retryable error', async () => {
  const codec = new EncryptionCodec(new KeyRing({ current: keyA }));
  const [encrypted] = await codec.encode(sample());
  const flipped = { ...encrypted!, data: Buffer.from(encrypted!.data!) };
  flipped.data[20] ^= 1;
  await assert.rejects(codec.decode([flipped]), (error: PayloadDecodeError) => {
    assert.ok(error instanceof PayloadDecodeError);
    assert.equal(error.nonRetryable, true);
    assert.ok(!error.message.includes(canary));
    return true;
  });
  const unknown = {
    ...encrypted!,
    metadata: {
      ...encrypted!.metadata,
      'encryption-key-id': Buffer.from('nope'),
    },
  };
  await assert.rejects(codec.decode([unknown]), PayloadDecodeError);
  // key id is authenticated: swapping to another known id also fails
  const ring = new EncryptionCodec(
    new KeyRing({ current: keyA, previous: [keyB] }),
  );
  const swapped = {
    ...encrypted!,
    metadata: {
      ...encrypted!.metadata,
      'encryption-key-id': Buffer.from('key-b'),
    },
  };
  await assert.rejects(ring.decode([swapped]), PayloadDecodeError);
});

test('KeyRing refuses a wrong key length and a duplicate id', () => {
  assert.throws(
    () => new KeyRing({ current: { id: 'x', key: randomBytes(16) } }),
  );
  assert.throws(
    () =>
      new KeyRing({
        current: keyA,
        previous: [{ id: 'key-a', key: randomBytes(32) }],
      }),
  );
});

test('failure message and stack are encrypted after encodeFailure', async () => {
  const converter = createDataConverter({
    keyRing: new KeyRing({ current: keyA }),
  });
  assert.ok(converter.failureConverterPath?.endsWith('failure-converter.js'));
  const { failureConverter } = await import(converter.failureConverterPath!);
  const failure = failureConverter.errorToFailure(
    new Error(`boom ${canary}`),
    defaultPayloadConverter,
  );
  assert.ok(
    JSON.stringify(failure).includes(canary) === false,
    'attributes are moved out of message/stack',
  );
  const encoded = await encodeFailure(converter.payloadCodecs!, failure);
  assert.ok(!JSON.stringify(encoded).includes(canary));
  assert.equal(encoded.message, 'Encoded failure');
  assert.ok(encoded.encodedAttributes);
});

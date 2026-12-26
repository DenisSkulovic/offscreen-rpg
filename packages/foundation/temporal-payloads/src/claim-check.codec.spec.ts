import { createHash } from 'node:crypto';

import {
  maximumObjectBytes,
  ObjectStorageError,
} from '@offscreen/object-storage';
import type { ObjectStorage } from '@offscreen/object-storage';
import { ApplicationFailure } from '@temporalio/common';
import type { Payload } from '@temporalio/common';
import {
  decode,
  encode,
} from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import { expect, test } from 'vitest';
import { z } from 'zod';

import { decodeFailure } from '../test/fixtures/decode-failure.js';
import { must } from '../test/fixtures/must.js';
import {
  keyA,
  keyB,
  PayloadMessage,
  sealByHand,
  serialize,
  sized,
  small,
  text,
} from '../test/fixtures/payloads.js';
import { recordingStorage } from '../test/fixtures/storage.js';
import { ClaimCheckCodec } from './claim-check.codec.js';
import { EncryptionCodec } from './encryption.codec.js';
import { KeyRing } from './key-ring.rules.js';
import { PayloadTooLargeError } from './payload.errors.js';

/** The documented default of the claim threshold. */
const THRESHOLD = 131_072;
const LABEL = { encoding: Buffer.from('offscreen/claim-v1') };
const MISMATCH = 'claim check blob does not match its reference';

/** What serializing adds, the same for every size from 2 MiB to 256 MiB, and at 128 KiB. */
const AT_THRESHOLD = serialize(sized(THRESHOLD)).byteLength - THRESHOLD;
const AT_CEILING = serialize(sized(2_097_152)).byteLength - 2_097_152;

/** A payload that serializes to `bytes` bytes, near the threshold or the ceiling. */
function serializedTo(bytes: number): Payload {
  return sized(bytes - (bytes < 2_097_152 ? AT_THRESHOLD : AT_CEILING));
}

/** The claim-check reference stored in a payload's data. */
function readReference(payload: Payload | undefined) {
  return z
    .strictObject({ sha256: z.string(), size: z.number() })
    .parse(JSON.parse(text(must(payload).data)));
}

/** A reference written by hand to an object of `size` bytes. */
function makeReferencePayload(sha256: string, size: number): Payload {
  return {
    metadata: LABEL,
    data: Buffer.from(JSON.stringify({ sha256, size })),
  };
}

function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The claim check, alone and behind encryption as the converter orders them. */
function setup({
  ring = new KeyRing({ current: keyA }),
  namespace = 'ns',
}: { ring?: KeyRing; namespace?: string } = {}) {
  const recording = recordingStorage();
  const claimCheckCodec = new ClaimCheckCodec(recording.storage, namespace);
  const codecs = [new EncryptionCodec(ring), claimCheckCodec];
  return {
    ...recording,
    claimCheckCodec,
    encode: (payloads: Payload[]) => encode(codecs, payloads),
    decode: (payloads: Payload[]) => decode(codecs, payloads),
  };
}

/** One large payload, encrypted and stored. */
async function setupStored() {
  const made = setup();
  const original = sized(THRESHOLD * 2);
  const [stored] = await made.encode([original]);
  const reference = readReference(stored);
  const key = `temporal/ns/${reference.sha256}`;
  const bytes = await made.memory.get(key, reference.size);
  return { ...made, original, stored: must(stored), reference, key, bytes };
}

/** The data length that makes the encrypted payload serialize to the threshold exactly. */
async function measureAtThreshold(): Promise<number> {
  const [probe] = await setup().encode([sized(THRESHOLD)]);
  return THRESHOLD - (readReference(probe).size - THRESHOLD);
}

test('TP-10 TP-22 an encrypted payload at the threshold stays inline', async () => {
  const atThreshold = await measureAtThreshold();
  const { encode, calls } = setup();

  const [inline] = await encode([sized(atThreshold)]);

  expect(text(must(inline).metadata?.encoding)).toBe('binary/encrypted');
  expect(serialize(must(inline)).byteLength).toBe(THRESHOLD);
  expect(calls.puts).toBe(0);
});

test('TP-10 TP-22 a payload one byte over the threshold is stored and referenced by digest and size alone', async () => {
  const atThreshold = await measureAtThreshold();
  const { encode, memory, calls } = setup();

  const [stored] = await encode([sized(atThreshold + 1)]);

  const { sha256, size } = readReference(stored);
  expect(text(must(stored).metadata?.encoding)).toBe('offscreen/claim-v1');
  expect(size).toBe(THRESHOLD + 1);
  expect(sha256Of(await memory.get(`temporal/ns/${sha256}`, size))).toBe(
    sha256,
  );
  expect(calls.contentTypes).toStrictEqual(['application/octet-stream']);
});

test('TP-30 an object another writer stored first is accepted, and its reference holds', async () => {
  const { encode, decode, calls, fault } = setup();
  fault.alreadyExists = true;
  const original = sized(THRESHOLD * 2);
  const [raced] = await encode([original]);

  const [decoded] = await decode([must(raced)]);

  expect(serialize(must(decoded))).toStrictEqual(serialize(original));
  expect(calls.puts).toBe(1);
});

test('TP-30 storing the same bytes again accepts the existing object', async () => {
  const { claimCheckCodec, calls } = setup();
  const [first] = await claimCheckCodec.encode([serializedTo(THRESHOLD + 1)]);

  const [second] = await claimCheckCodec.encode([serializedTo(THRESHOLD + 1)]);

  expect(serialize(serializedTo(THRESHOLD + 1)).byteLength).toBe(THRESHOLD + 1);
  expect(calls.puts).toBe(2);
  expect(second).toStrictEqual(first);
});

test('TP-10 TP-22 small and large payloads keep their order, each large one in its own object', async () => {
  const { claimCheckCodec, calls } = setup();
  const originals = [sized(THRESHOLD + 1), small(), sized(THRESHOLD + 2)];
  const encoded = await claimCheckCodec.encode(originals);

  const decoded = await claimCheckCodec.decode(encoded);

  expect(
    encoded.map((payload) => text(payload.metadata?.encoding)),
  ).toStrictEqual(['offscreen/claim-v1', 'json/plain', 'offscreen/claim-v1']);
  expect(encoded[1]).toBe(originals[1]);
  expect(calls.puts).toBe(2);
  expect(decoded.map(serialize)).toStrictEqual(originals.map(serialize));
  expect(calls.readLimits).toHaveLength(2);
});

test('TP-32 no reference is emitted before its object is written', async () => {
  let release: (result: 'written') => void = () => undefined;
  const held = new Promise<'written'>((resolve) => {
    release = resolve;
  });
  const storage: ObjectStorage = {
    ...recordingStorage().storage,
    putIfAbsent: () => held,
  };
  const emitted: unknown[] = [];

  const encoding = new ClaimCheckCodec(storage, 'ns')
    .encode([sized(THRESHOLD + 1)])
    .then((payloads) => emitted.push(...payloads));

  await new Promise(setImmediate);
  expect(emitted).toStrictEqual([]);
  release('written');
  await encoding;
  expect(emitted).toHaveLength(1);
});

test('TP-14 TP-22 a payload at the object storage ceiling is stored', async () => {
  const { claimCheckCodec, calls } = setup();

  const [stored] = await claimCheckCodec.encode([
    serializedTo(maximumObjectBytes),
  ]);

  expect(readReference(stored).size).toBe(maximumObjectBytes);
  expect(calls.puts).toBe(1);
});

test('TP-14 a payload over the object storage ceiling fails with a non-retryable PayloadTooLargeError before anything is written', async () => {
  const { claimCheckCodec, calls } = setup();

  const encoded = claimCheckCodec.encode([
    serializedTo(maximumObjectBytes + 1),
  ]);

  await expect(encoded).rejects.toBeInstanceOf(ApplicationFailure);
  await expect(encoded).rejects.toMatchObject({
    constructor: PayloadTooLargeError,
    type: 'PayloadTooLargeError',
    nonRetryable: true,
    message: 'Payload exceeds the object storage ceiling',
  });
  expect(calls.puts).toBe(0);
});

test('TP-11 TP-22 a reference decodes with its size as the read limit', async () => {
  const { decode, calls, original, stored, reference } = await setupStored();
  calls.readLimits.length = 0;

  const [decoded] = await decode([stored]);

  expect(serialize(must(decoded))).toStrictEqual(serialize(original));
  expect(calls.readLimits).toStrictEqual([reference.size]);
});

test.each([
  {
    object: 'a changed byte',
    change: (bytes: Uint8Array) =>
      Uint8Array.from(bytes, (byte, at) => (at === 40 ? byte ^ 1 : byte)),
  },
  {
    object: 'a byte less',
    change: (bytes: Uint8Array) => bytes.subarray(0, -1),
  },
  // Larger than its reference: it fails for good, not as a storage failure to retry.
  {
    object: 'a byte more',
    change: (bytes: Uint8Array) => Buffer.concat([bytes, Buffer.from([0])]),
  },
])('TP-31 an object with $object fails the decoding', async ({ change }) => {
  const { decode, overwrite, stored, key, bytes } = await setupStored();
  await overwrite(key, change(bytes));

  const decoded = decode([stored]);

  await expect(decoded).rejects.toMatchObject(decodeFailure(MISMATCH));
});

test('TP-31 a malformed reference fails the decoding', async () => {
  const { decode } = setup();

  const decoded = decode([{ metadata: LABEL, data: Buffer.from('not json') }]);

  await expect(decoded).rejects.toMatchObject(
    decodeFailure('malformed claim reference'),
  );
});

test('TP-31 a reference whose size differs from its object fails although the digest matches', async () => {
  const { claimCheckCodec, overwrite } = setup();
  const bytes = serialize(small());
  const hash = sha256Of(bytes);
  await overwrite(`temporal/ns/${hash}`, bytes);

  const decoded = claimCheckCodec.decode([
    makeReferencePayload(hash, bytes.byteLength + 1),
  ]);

  await expect(decoded).rejects.toMatchObject(decodeFailure(MISMATCH));
});

test('TP-12 a missing referenced object fails with PayloadDecodeError', async () => {
  const { decode, memory, stored, key } = await setupStored();
  await memory.delete(key);

  const decoded = decode([stored]);

  await expect(decoded).rejects.toMatchObject(
    decodeFailure('claim check blob is missing'),
  );
});

test.each([
  { operation: 'put', call: 'encode' },
  { operation: 'get', call: 'decode' },
] as const)(
  'TP-13 any other storage failure of a $operation propagates as the storage error, and $call answers nothing',
  async ({ operation, call }) => {
    const made = await setupStored();
    const unavailable = new ObjectStorageError('unavailable');
    made.fault[operation] = unavailable;

    const failed = made[call]([
      call === 'encode' ? made.original : made.stored,
    ]);

    await expect(failed).rejects.toBe(unavailable);
  },
);

test.each([
  { namespace: '' },
  { namespace: 'a/b' },
  { namespace: 'x'.repeat(129) },
  { namespace: '../up' },
  { namespace: 'a b' },
  { namespace: 'ns\n' },
])(
  'TP-16 the namespace "$namespace" is refused before any I/O',
  ({ namespace }) => {
    const { storage, calls } = recordingStorage();

    expect(() => new ClaimCheckCodec(storage, namespace)).toThrow(
      'Claim check namespace must be 1-128 characters of [A-Za-z0-9._-]',
    );
    expect(calls.puts + calls.readLimits.length).toBe(0);
  },
);

// Accepted, not built: both are taken, and the first large payload fails with `invalid-key`.
test.todo('TP-16 the namespaces "." and ".." are refused before any I/O');

test.each([{ namespace: 'n' }, { namespace: `Az.0_9-${'x'.repeat(121)}` }])(
  'TP-16 TP-19 the namespace "$namespace" is accepted and names the key',
  async ({ namespace }) => {
    const { claimCheckCodec, calls } = setup({ namespace });

    await claimCheckCodec.encode([sized(THRESHOLD + 1)]);

    expect(calls.keys).toStrictEqual([
      expect.stringContaining(`temporal/${namespace}/`),
    ]);
  },
);

test('TP-18 a reference written in the documented format decodes', async () => {
  const ring = new KeyRing({ current: keyB, previous: [keyA] });
  const { decode, overwrite } = setup({ ring });
  const original = small();
  const bytes = serialize(sealByHand(original, keyA));
  const hash = sha256Of(bytes);
  await overwrite(`temporal/ns/${hash}`, bytes);

  const [decoded] = await decode([
    makeReferencePayload(hash, bytes.byteLength),
  ]);

  expect(serialize(must(decoded))).toStrictEqual(serialize(original));
});

test('TP-19 objects are stored, encrypted, under temporal/<namespace>/<sha256 of the stored bytes>', async () => {
  const { encode, memory, calls } = setup();

  await encode([sized(THRESHOLD * 2)]);

  const key = must(calls.keys[0]);
  const bytes = await memory.get(key, maximumObjectBytes);
  expect(calls.keys).toHaveLength(1);
  expect(key).toMatch(/^temporal\/ns\/[0-9a-f]{64}$/);
  expect(key).toBe(`temporal/ns/${sha256Of(bytes)}`);
  expect(text(PayloadMessage.decode(bytes).metadata.encoding)).toBe(
    'binary/encrypted',
  );
});

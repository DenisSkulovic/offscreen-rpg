import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { z } from 'zod';
import { ApplicationFailure, type Payload } from '@temporalio/common';
import {
  decode,
  encode,
} from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import {
  maximumObjectBytes,
  ObjectStorageError,
  type ObjectStorage,
} from '@offscreen/object-storage';
import { ClaimCheckCodec } from './claim-check.codec.js';
import { EncryptionCodec } from './encryption.codec.js';
import { KeyRing } from './key-ring.rules.js';
import { PayloadTooLargeError } from './payload.errors.js';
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
import { recordingStorage } from '../test/fixtures/storage.js';

/** The documented default of the claim threshold. */
const threshold = 131_072;
const label = { encoding: Buffer.from('offscreen/claim-v1') };
/** The claim-check reference stored in a payload's data. */
const reference = (bytes: Uint8Array | null | undefined) =>
  z
    .object({ sha256: z.string(), size: z.number() })
    .parse(JSON.parse(text(bytes)));
const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** The claim check behind encryption, as the converter orders them. */
function setup(ring = new KeyRing({ current: keyA })) {
  const memory = recordingStorage();
  const codecs = [
    new EncryptionCodec(ring),
    new ClaimCheckCodec(memory.storage, 'ns'),
  ];
  return {
    ...memory,
    encode: (payloads: Payload[]) => encode(codecs, payloads),
    decode: (payloads: Payload[]) => decode(codecs, payloads),
  };
}

/** What serializing adds, the same for every size from 2 MiB to 256 MiB, and at 128 KiB. */
const overhead = (bytes: number) => serialize(sized(bytes)).byteLength - bytes;
const overheads = {
  threshold: overhead(threshold),
  ceiling: overhead(2_097_152),
};
/** A payload that serializes to `bytes` bytes, near the threshold or the ceiling. */
const serializedTo = (bytes: number) =>
  sized(bytes - (bytes < 2_097_152 ? overheads.threshold : overheads.ceiling));

test('TP-10 TP-22 a payload over the threshold is stored and referenced by digest and size; at the threshold it stays inline', async () => {
  const { encode, memory, calls } = setup();
  // The encrypted size grows one for one with the data in this range.
  const [probe] = await encode([sized(threshold)]);
  const overhead = reference(must(probe).data).size - threshold;
  const atThreshold = threshold - overhead;
  const [inline] = await encode([sized(atThreshold)]);
  assert.equal(text(must(inline).metadata?.encoding), 'binary/encrypted');
  assert.equal(serialize(must(inline)).byteLength, threshold);
  assert.equal(calls.puts, 1);
  const [stored] = await encode([sized(atThreshold + 1)]);
  assert.equal(text(must(stored).metadata?.encoding), 'offscreen/claim-v1');
  const claim = reference(must(stored).data);
  const fields = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(text(must(stored).data)));
  assert.deepEqual(Object.keys(fields).sort(), ['sha256', 'size']);
  assert.equal(claim.size, threshold + 1);
  assert.equal(
    sha256(await memory.get(`temporal/ns/${claim.sha256}`, claim.size)),
    claim.sha256,
  );
  assert.equal(calls.contentTypes.at(-1), 'application/octet-stream');
  // Another writer already stored the same bytes: the reference still holds.
  const racing = setup();
  racing.fault.alreadyExists = true;
  const original = sized(threshold * 2);
  const [raced] = await racing.encode([original]);
  const [decoded] = await racing.decode([must(raced)]);
  assert.deepEqual(serialize(must(decoded)), serialize(original));
  assert.ok(racing.calls.puts > 0);
});

test('TP-10 storing the same bytes again accepts the existing object', async () => {
  const { storage, calls } = recordingStorage();
  const codec = new ClaimCheckCodec(storage, 'ns');
  assert.equal(
    serialize(serializedTo(threshold + 1)).byteLength,
    threshold + 1,
  );
  const [first] = await codec.encode([serializedTo(threshold + 1)]);
  const [second] = await codec.encode([serializedTo(threshold + 1)]);
  assert.equal(calls.puts, 2);
  assert.deepEqual(must(second), must(first));
});

test('TP-10 TP-22 small and large payloads keep their order, each large one in its own object', async () => {
  const { storage, calls } = recordingStorage();
  const codec = new ClaimCheckCodec(storage, 'ns');
  const originals = [sized(threshold + 1), small(), sized(threshold + 2)];
  const encoded = await codec.encode(originals);
  assert.deepEqual(
    encoded.map((payload) => text(payload.metadata?.encoding)),
    ['offscreen/claim-v1', 'json/plain', 'offscreen/claim-v1'],
  );
  assert.equal(encoded[1], originals[1]);
  assert.equal(calls.puts, 2);
  const decoded = await codec.decode(encoded);
  assert.deepEqual(decoded.map(serialize), originals.map(serialize));
  assert.equal(calls.readLimits.length, 2);
});

test('TP-13 no reference is emitted before its object is written', async () => {
  let release: ((result: 'written') => void) | undefined;
  const held = new Promise<'written'>((resolve) => {
    release = resolve;
  });
  const storage: ObjectStorage = {
    ...recordingStorage().storage,
    putIfAbsent: () => held,
  };
  let emitted = false;
  const encoding = new ClaimCheckCodec(storage, 'ns')
    .encode([sized(threshold + 1)])
    .then(() => {
      emitted = true;
    });
  await new Promise(setImmediate);
  assert.equal(emitted, false);
  must(release)('written');
  await encoding;
  assert.equal(emitted, true);
});

test('TP-14 TP-22 a payload at the object storage ceiling is stored', async () => {
  const { storage, calls } = recordingStorage();
  const [stored] = await new ClaimCheckCodec(storage, 'ns').encode([
    serializedTo(maximumObjectBytes),
  ]);
  assert.equal(reference(must(stored).data).size, maximumObjectBytes);
  assert.equal(calls.puts, 1);
});

test('TP-14 a payload over the object storage ceiling fails with a non-retryable PayloadTooLargeError before anything is written', async () => {
  const { storage, calls } = recordingStorage();
  await assert.rejects(
    new ClaimCheckCodec(storage, 'ns').encode([
      serializedTo(maximumObjectBytes + 1),
    ]),
    (error: unknown) =>
      error instanceof PayloadTooLargeError &&
      error instanceof ApplicationFailure &&
      error.nonRetryable === true &&
      error.type === 'PayloadTooLargeError' &&
      !error.message.includes(canary),
  );
  assert.equal(calls.puts, 0);
});

test('TP-11 TP-22 a reference decodes with its size as the read limit; a mismatched object or malformed reference fails', async () => {
  const { encode, decode, memory, calls, overwrite } = setup();
  const original = sized(threshold * 2);
  const [stored] = await encode([original]);
  const { sha256: hash, size } = reference(must(stored).data);
  const [decoded] = await decode([must(stored)]);
  assert.deepEqual(serialize(must(decoded)), serialize(original));
  assert.deepEqual(calls.readLimits, [size]);

  const mismatch = decodeError('claim check blob does not match its reference');
  const key = `temporal/ns/${hash}`;
  const bytes = await memory.get(key, size);
  const tampered = Uint8Array.from(bytes);
  tampered[40] = must(tampered[40]) ^ 1;
  await overwrite(key, tampered);
  await assert.rejects(decode([must(stored)]), mismatch);
  await overwrite(key, bytes.subarray(0, bytes.byteLength - 1));
  await assert.rejects(decode([must(stored)]), mismatch);
  await overwrite(key, bytes);

  await assert.rejects(
    decode([{ metadata: label, data: Buffer.from('not json') }]),
    decodeError('malformed claim reference'),
  );
});

test('TP-11 an object larger than its reference fails for good, not as a storage failure to retry', async () => {
  const { encode, decode, memory, overwrite } = setup();
  const [stored] = await encode([sized(threshold * 2)]);
  const { sha256: hash, size } = reference(must(stored).data);
  const key = `temporal/ns/${hash}`;
  const bytes = await memory.get(key, size);
  await overwrite(key, Buffer.concat([bytes, Buffer.from([0])]));
  await assert.rejects(
    decode([must(stored)]),
    decodeError('claim check blob does not match its reference'),
  );
});

test('TP-11 a reference whose size differs from its object fails although the digest matches', async () => {
  const { storage, overwrite } = recordingStorage();
  const bytes = serialize(small());
  const hash = sha256(bytes);
  await overwrite(`temporal/ns/${hash}`, bytes);
  const data = Buffer.from(
    JSON.stringify({ sha256: hash, size: bytes.byteLength + 1 }),
  );
  await assert.rejects(
    new ClaimCheckCodec(storage, 'ns').decode([{ metadata: label, data }]),
    decodeError('claim check blob does not match its reference'),
  );
});

test('TP-12 a missing referenced object fails with PayloadDecodeError', async () => {
  const { encode, decode, memory } = setup();
  const [stored] = await encode([sized(threshold * 2)]);
  await memory.delete(`temporal/ns/${reference(must(stored).data).sha256}`);
  await assert.rejects(
    decode([must(stored)]),
    decodeError('claim check blob is missing'),
  );
});

test('TP-13 any other storage failure propagates as the storage error, and no reference is emitted', async () => {
  const { encode, decode, fault } = setup();
  const [stored] = await encode([sized(threshold * 2)]);
  const unavailable = new ObjectStorageError('unavailable');
  fault.put = unavailable;
  await assert.rejects(
    encode([sized(threshold * 2)]),
    (error) => error === unavailable,
  );
  delete fault.put;
  fault.get = unavailable;
  await assert.rejects(
    decode([must(stored)]),
    (error) => error === unavailable,
  );
});

test('TP-16 an invalid namespace is refused before any I/O', () => {
  const memory = recordingStorage();
  for (const namespace of [
    '',
    'a/b',
    'x'.repeat(129),
    '../up',
    'a b',
    'ns\n',
  ]) {
    assert.throws(
      () => new ClaimCheckCodec(memory.storage, namespace),
      /namespace must be 1-128 characters/,
    );
  }
  assert.equal(memory.calls.puts + memory.calls.readLimits.length, 0);
});

test('TP-16 TP-19 a namespace of 1 and of 128 allowed characters is accepted and names the key', async () => {
  for (const namespace of ['n', `Az.0_9-${'x'.repeat(121)}`]) {
    const { storage, calls } = recordingStorage();
    await new ClaimCheckCodec(storage, namespace).encode([
      sized(threshold + 1),
    ]);
    const [key] = calls.keys;
    assert.ok(must(key).startsWith(`temporal/${namespace}/`));
  }
});

test('TP-18 a reference written in the documented format decodes', async () => {
  const { decode, overwrite } = setup(
    new KeyRing({ current: keyB, previous: [keyA] }),
  );
  const original = small();
  const bytes = serialize(sealByHand(original, keyA));
  const hash = sha256(bytes);
  await overwrite(`temporal/ns/${hash}`, bytes);
  const [referenced] = await decode([
    {
      metadata: label,
      data: Buffer.from(
        JSON.stringify({ sha256: hash, size: bytes.byteLength }),
      ),
    },
  ]);
  assert.deepEqual(serialize(must(referenced)), serialize(original));
});

test('TP-19 objects are stored under temporal/<namespace>/<sha256 of the stored bytes>', async () => {
  const { encode, memory, calls } = setup();
  await encode([sized(threshold * 2)]);
  assert.equal(calls.keys.length, 1);
  for (const key of calls.keys) {
    assert.match(key, /^temporal\/ns\/[0-9a-f]{64}$/);
    const bytes = await memory.get(key, maximumObjectBytes);
    assert.equal(key, `temporal/ns/${sha256(bytes)}`);
    assert.equal(
      text(PayloadMessage.decode(bytes).metadata.encoding),
      'binary/encrypted',
    );
  }
});

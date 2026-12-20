import assert from 'node:assert/strict';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import {
  ApplicationFailure,
  defaultPayloadConverter,
  type FailureConverter,
  type Payload,
} from '@temporalio/common';
import {
  decode,
  decodeFailure,
  encode,
  encodeFailure,
} from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import proto from '@temporalio/proto';
import {
  maximumObjectBytes,
  ObjectStorageError,
  type ObjectStorage,
} from '@offscreen/object-storage';
import {
  CLAIM_THRESHOLD_BYTES,
  PayloadTooLargeError,
} from '../../dist/claim-check.js';
import { PayloadDecodeError } from '../../dist/codec.js';
import { createDataConverter, KeyRing } from '../../dist/index.js';
import { must } from '../fixtures/must.ts';

const canary = 'CANARY-7f3a91';
const keyA = { id: 'key-a', key: randomBytes(32) };
const keyB = { id: 'key-b', key: randomBytes(32) };
const PayloadMessage = proto.temporal.api.common.v1.Payload;
const serialize = (payload: Payload) => PayloadMessage.encode(payload).finish();
const text = (bytes: Uint8Array | null | undefined) =>
  Buffer.from(bytes ?? []).toString('utf8');
const isFailureConverter = (value: unknown): value is FailureConverter =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'errorToFailure') === 'function' &&
  typeof Reflect.get(value, 'failureToError') === 'function';
/** The claim-check reference stored in a payload's data. */
const parseClaim = (bytes: Uint8Array | null | undefined) =>
  z
    .object({ sha256: z.string(), size: z.number() })
    .parse(JSON.parse(text(bytes)));
const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** An in-memory object store that records each call and can be made to fail. */
function memoryStorage() {
  const objects = new Map<string, Uint8Array>();
  const calls = { puts: 0, readLimits: [] as number[] };
  const fault: { put?: Error; get?: Error; alreadyExists?: boolean } = {};
  const storage: ObjectStorage = {
    putIfAbsent: (key, bytes) =>
      Promise.resolve().then(() => {
        calls.puts += 1;
        if (fault.put) {
          throw fault.put;
        }
        if (objects.has(key)) {
          return 'already-exists';
        }
        objects.set(key, Uint8Array.from(bytes));
        // Another writer got there first with the same bytes.
        return fault.alreadyExists ? 'already-exists' : 'written';
      }),
    delete: () => Promise.resolve(),
    get: (key, maxBytes) =>
      Promise.resolve().then(() => {
        calls.readLimits.push(maxBytes);
        if (fault.get) {
          throw fault.get;
        }
        const bytes = objects.get(key);
        if (!bytes) {
          throw new ObjectStorageError('missing');
        }
        if (bytes.byteLength > maxBytes) {
          throw new ObjectStorageError('too-large');
        }
        return bytes;
      }),
  };
  return { storage, objects, calls, fault };
}

function setup(ring = new KeyRing({ current: keyA })) {
  const memory = memoryStorage();
  const converter = createDataConverter({
    keyRing: ring,
    claimCheck: { storage: memory.storage, namespace: 'ns' },
  });
  const codecs = converter.payloadCodecs ?? [];
  return {
    ...memory,
    converter,
    encode: (payloads: Payload[]) => encode(codecs, payloads),
    decode: (payloads: Payload[]) => decode(codecs, payloads),
  };
}

const small = () =>
  must(defaultPayloadConverter.toPayload({ canary }), 'small payload');
/** A payload whose data is `bytes` long and starts with the canary. */
const sized = (bytes: number): Payload => ({
  metadata: { encoding: Buffer.from('binary/plain') },
  data: Buffer.concat([
    Buffer.from(canary),
    Buffer.alloc(bytes - canary.length, 0x61),
  ]),
});

/** Encrypts `payload` exactly as the documented format says, independent of the package. */
function sealByHand(payload: Payload, key: { id: string; key: Buffer }) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key.key, iv);
  cipher.setAAD(Buffer.from(key.id));
  const sealed = Buffer.concat([
    cipher.update(serialize(payload)),
    cipher.final(),
  ]);
  return {
    metadata: {
      encoding: Buffer.from('binary/encrypted'),
      'encryption-key-id': Buffer.from(key.id),
    },
    data: Buffer.concat([iv, sealed, cipher.getAuthTag()]),
  };
}

const decodeError = (error: unknown) =>
  error instanceof PayloadDecodeError &&
  error instanceof ApplicationFailure &&
  error.nonRetryable === true &&
  error.type === 'PayloadDecodeError' &&
  !error.message.includes(canary) &&
  !error.message.includes(keyA.key.toString('hex').slice(0, 16));

test('TP-4 encoding encrypts with AES-256-GCM under the current key, a fresh nonce and the key id authenticated', async () => {
  const { encode } = setup(new KeyRing({ current: keyB, previous: [keyA] }));
  const [first, second] = await encode([small(), small()]);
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
  const before = setup(new KeyRing({ current: keyA }));
  const [old] = await before.encode([small()]);
  const rotated = setup(new KeyRing({ current: keyB, previous: [keyA] }));
  const [fresh] = await rotated.encode([small()]);
  for (const encoded of [must(old), must(fresh)]) {
    const [decoded] = await rotated.decode([encoded]);
    assert.deepEqual(serialize(must(decoded)), serialize(small()));
  }
});

test('TP-6 an unknown key, altered bytes or an altered key id fail with a sanitized non-retryable PayloadDecodeError', async () => {
  const both = setup(new KeyRing({ current: keyA, previous: [keyB] }));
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
      data: Buffer.from(must(must(encoded).data)).subarray(0, 20),
    },
  ];
  for (const payload of altered) {
    await assert.rejects(both.decode([payload]), decodeError);
  }
  await assert.rejects(
    setup(new KeyRing({ current: keyB })).decode([must(encoded)]),
    decodeError,
  );
});

test('TP-7 a payload not labelled as encrypted passes decoding unchanged', async () => {
  const { decode } = setup();
  const plain = small();
  assert.deepEqual(await decode([plain]), [plain]);
});

test('TP-8 failure messages and stack traces are encrypted and decode back exactly', async () => {
  const { converter } = setup();
  const codecs = converter.payloadCodecs ?? [];
  const loaded: unknown = await import(
    must(converter.failureConverterPath, 'failure converter path')
  );
  assert.ok(typeof loaded === 'object' && loaded !== null);
  const failureConverter: unknown = Reflect.get(loaded, 'failureConverter');
  assert.ok(isFailureConverter(failureConverter));
  const error = new Error(`failed on ${canary}`);
  const failure = failureConverter.errorToFailure(
    error,
    defaultPayloadConverter,
  );
  const encoded = await encodeFailure(codecs, failure);
  const wire = Buffer.from(
    proto.temporal.api.failure.v1.Failure.encode(encoded).finish(),
  );
  assert.ok(!wire.includes(canary));
  const decoded = failureConverter.failureToError(
    await decodeFailure(codecs, encoded),
    defaultPayloadConverter,
  );
  assert.equal(decoded.message, error.message);
  assert.equal(decoded.stack, error.stack);
});

test('TP-10 TP-22 a payload over the threshold is stored and referenced by digest and size; at the threshold it stays inline', async () => {
  const { encode, objects, calls } = setup();
  // The encrypted size grows one for one with the data in this range.
  const [probe] = await encode([sized(CLAIM_THRESHOLD_BYTES)]);
  const overhead = parseClaim(must(probe).data).size - CLAIM_THRESHOLD_BYTES;
  const atThreshold = CLAIM_THRESHOLD_BYTES - overhead;
  const [inline] = await encode([sized(atThreshold)]);
  assert.equal(text(must(inline).metadata?.encoding), 'binary/encrypted');
  assert.equal(serialize(must(inline)).byteLength, CLAIM_THRESHOLD_BYTES);
  const [reference] = await encode([sized(atThreshold + 1)]);
  assert.equal(text(must(reference).metadata?.encoding), 'offscreen/claim-v1');
  const claim = parseClaim(must(reference).data);
  assert.deepEqual(Object.keys(claim).sort(), ['sha256', 'size']);
  assert.equal(claim.size, CLAIM_THRESHOLD_BYTES + 1);
  assert.equal(
    sha256(must(objects.get(`temporal/ns/${claim.sha256}`))),
    claim.sha256,
  );
  // Another writer already stored the same bytes: the reference still holds.
  const { encode: encodeRacing, decode: decodeRacing, fault } = setup();
  fault.alreadyExists = true;
  const original = sized(CLAIM_THRESHOLD_BYTES * 2);
  const [raced] = await encodeRacing([original]);
  const [decoded] = await decodeRacing([must(raced)]);
  assert.deepEqual(serialize(must(decoded)), serialize(original));
  assert.ok(calls.puts > 0);
});

test('TP-11 TP-22 a reference decodes with its size as the read limit; a mismatched object or malformed reference fails', async () => {
  const { encode, decode, objects, calls } = setup();
  const original = sized(CLAIM_THRESHOLD_BYTES * 2);
  const [reference] = await encode([original]);
  const { sha256: hash, size } = parseClaim(must(reference).data);
  const [decoded] = await decode([must(reference)]);
  assert.deepEqual(serialize(must(decoded)), serialize(original));
  assert.deepEqual(calls.readLimits, [size]);

  const key = `temporal/ns/${hash}`;
  const stored = must(objects.get(key));
  const tampered = Uint8Array.from(stored);
  tampered[40] = must(tampered[40]) ^ 1;
  objects.set(key, tampered);
  await assert.rejects(decode([must(reference)]), decodeError);
  objects.set(key, stored.subarray(0, stored.byteLength - 1));
  await assert.rejects(decode([must(reference)]), decodeError);
  objects.set(key, stored);

  const label = { encoding: Buffer.from('offscreen/claim-v1') };
  const malformed = [
    'not json',
    JSON.stringify({ sha256: 'abc', size }),
    JSON.stringify({ sha256: hash, size: -1 }),
    JSON.stringify({ sha256: hash, size: maximumObjectBytes + 1 }),
    JSON.stringify({ sha256: hash }),
  ];
  for (const data of malformed) {
    await assert.rejects(
      decode([{ metadata: label, data: Buffer.from(data) }]),
      decodeError,
    );
  }
});

test('TP-12 a missing referenced object fails with PayloadDecodeError', async () => {
  const { encode, decode, objects } = setup();
  const [reference] = await encode([sized(CLAIM_THRESHOLD_BYTES * 2)]);
  objects.clear();
  await assert.rejects(decode([must(reference)]), decodeError);
});

test('TP-13 any other storage failure propagates as the storage error, and no reference is emitted', async () => {
  const { encode, decode, fault } = setup();
  const [reference] = await encode([sized(CLAIM_THRESHOLD_BYTES * 2)]);
  const unavailable = new ObjectStorageError('unavailable');
  fault.put = unavailable;
  await assert.rejects(
    encode([sized(CLAIM_THRESHOLD_BYTES * 2)]),
    (error) => error === unavailable,
  );
  delete fault.put;
  fault.get = unavailable;
  await assert.rejects(
    decode([must(reference)]),
    (error) => error === unavailable,
  );
});

test('TP-14 TP-22 a payload over the object ceiling fails with non-retryable PayloadTooLargeError before any write', async () => {
  const { encode, calls } = setup();
  await assert.rejects(
    encode([sized(maximumObjectBytes + 1)]),
    (error) =>
      error instanceof PayloadTooLargeError &&
      error.nonRetryable === true &&
      error.type === 'PayloadTooLargeError',
  );
  assert.equal(calls.puts, 0);
});

test('TP-15 the converter encrypts before storing, so object storage only receives ciphertext', async () => {
  const { encode, objects } = setup();
  await encode([sized(CLAIM_THRESHOLD_BYTES * 2)]);
  assert.equal(objects.size, 1);
  for (const bytes of objects.values()) {
    const stored = PayloadMessage.decode(bytes);
    assert.equal(text(stored.metadata.encoding), 'binary/encrypted');
    assert.ok(!Buffer.from(bytes).includes(canary));
  }
});

test('TP-16 an invalid namespace is refused before any I/O', () => {
  const memory = memoryStorage();
  for (const namespace of ['', 'a/b', 'x'.repeat(129), '../up']) {
    assert.throws(() =>
      createDataConverter({
        keyRing: new KeyRing({ current: keyA }),
        claimCheck: { storage: memory.storage, namespace },
      }),
    );
  }
  assert.equal(memory.calls.puts + memory.calls.readLimits.length, 0);
});

test('TP-18 payloads and references written in the documented format decode', async () => {
  const { decode, objects } = setup(
    new KeyRing({ current: keyB, previous: [keyA] }),
  );
  const original = small();
  const sealed = sealByHand(original, keyA);
  const [inline] = await decode([sealed]);
  assert.deepEqual(serialize(must(inline)), serialize(original));

  const bytes = serialize(sealed);
  const hash = sha256(bytes);
  objects.set(`temporal/ns/${hash}`, bytes);
  const [referenced] = await decode([
    {
      metadata: { encoding: Buffer.from('offscreen/claim-v1') },
      data: Buffer.from(
        JSON.stringify({ sha256: hash, size: bytes.byteLength }),
      ),
    },
  ]);
  assert.deepEqual(serialize(must(referenced)), serialize(original));
});

test('TP-19 objects are stored under temporal/<namespace>/<sha256 of the stored bytes>', async () => {
  const { encode, objects } = setup();
  await encode([sized(CLAIM_THRESHOLD_BYTES * 2)]);
  for (const [key, bytes] of objects) {
    assert.match(key, /^temporal\/ns\/[0-9a-f]{64}$/);
    assert.equal(key, `temporal/ns/${sha256(bytes)}`);
  }
});

test('TP-11 a reference that is not an object, or has no data, fails with PayloadDecodeError', async () => {
  const { decode } = setup();
  const label = { encoding: Buffer.from('offscreen/claim-v1') };
  for (const data of ['5', 'null', '"text"']) {
    await assert.rejects(
      decode([{ metadata: label, data: Buffer.from(data) }]),
      decodeError,
    );
  }
  await assert.rejects(decode([{ metadata: label }]), decodeError);
});

test('TP-6 TP-7 an encrypted payload without a key id fails; a payload without metadata passes unchanged', async () => {
  const { decode } = setup();
  const sealed = sealByHand(small(), keyA);
  await assert.rejects(
    decode([
      {
        metadata: { encoding: sealed.metadata.encoding },
        data: sealed.data,
      },
    ]),
    decodeError,
  );
  const bare = { data: Buffer.from('plain') };
  const [out] = await decode([bare]);
  assert.deepEqual(serialize(must(out)), serialize(bare));
});

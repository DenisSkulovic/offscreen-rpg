import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { defaultPayloadConverter } from '@temporalio/common';
import { LocalObjectStorage } from '@offscreen/object-storage/testing';
import type { ObjectStorageError } from '@offscreen/object-storage';
import proto from '@temporalio/proto';
import {
  ClaimCheckCodec,
  createDataConverter,
  KeyRing,
  PayloadDecodeError,
  PayloadTooLargeError,
} from '../../dist/index.js';

const Payload = proto.temporal.api.common.v1.Payload;
const threshold = 1024;
const sized = (n: number) => ({
  data: randomBytes(n),
  metadata: { encoding: Buffer.from('binary/plain') },
});
const serializedSize = (p: object) =>
  Payload.encode(p as never).finish().byteLength;

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'claim-'));
  const storage = new LocalObjectStorage(root);
  const codec = new ClaimCheckCodec({
    storage,
    namespace: 'ns',
    thresholdBytes: threshold,
  });
  return {
    root,
    storage,
    codec,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

/** A payload whose serialized size is exactly `n` bytes. */
function exactly(n: number) {
  let dataLength = n - 20;
  for (;;) {
    const p = sized(dataLength);
    const size = serializedSize(p);
    if (size === n) {
      return p;
    }
    dataLength += n - size;
  }
}

test('under and at the threshold stay inline; over is replaced by a reference', async () => {
  const { codec, storage, cleanup } = await setup();
  try {
    const under = exactly(threshold - 1);
    const at = exactly(threshold);
    const over = exactly(threshold + 1);
    assert.deepEqual(await codec.encode([under, at]), [under, at]);
    const [claim] = await codec.encode([over]);
    assert.equal(
      Buffer.from(claim!.metadata!['encoding']!).toString(),
      'offscreen/claim-v1',
    );
    const { sha256, size } = JSON.parse(Buffer.from(claim!.data!).toString());
    assert.equal(size, threshold + 1);
    assert.equal(
      sha256,
      createHash('sha256')
        .update(Payload.encode(over as never).finish())
        .digest('hex'),
    );
    assert.equal(await storage.exists(`temporal/ns/${sha256}`), true);
    const [back] = await codec.decode([claim!]);
    assert.deepEqual(Buffer.from(back!.data!), Buffer.from(over.data));
    assert.deepEqual(await codec.decode([under]), [under]);
  } finally {
    await cleanup();
  }
});

test('re-encoding the same payload is idempotent', async () => {
  const { codec, cleanup } = await setup();
  try {
    const p = sized(threshold * 2);
    const [a] = await codec.encode([p]);
    const [b] = await codec.encode([p]);
    assert.deepEqual(a, b);
  } finally {
    await cleanup();
  }
});

test('a tampered blob and a missing blob fail decoding', async () => {
  const { codec, storage, root, cleanup } = await setup();
  try {
    const [claim] = await codec.encode([sized(threshold * 2)]);
    const { sha256 } = JSON.parse(Buffer.from(claim!.data!).toString());
    const path = join(root, 'temporal', 'ns', sha256);
    const original = Buffer.from(
      await storage.get(`temporal/ns/${sha256}`, 1 << 20),
    );
    const tampered = Buffer.from(original);
    tampered[5] ^= 1;
    await writeFile(path, tampered);
    await assert.rejects(codec.decode([claim!]), PayloadDecodeError);
    await rm(path);
    await assert.rejects(
      codec.decode([claim!]),
      (e: ObjectStorageError) => e.code === 'missing',
    );
  } finally {
    await cleanup();
  }
});

test('an unknown claim shape fails decoding; an oversize payload throws before any write', async () => {
  const { codec, storage, cleanup } = await setup();
  try {
    const bad = {
      metadata: { encoding: Buffer.from('offscreen/claim-v1') },
      data: Buffer.from('{"sha256":"../x","size":1}'),
    };
    await assert.rejects(codec.decode([bad]), PayloadDecodeError);
    await assert.rejects(
      codec.encode([sized(33 * 1024 * 1024)]),
      PayloadTooLargeError,
    );
    assert.equal(await storage.sweepOlderThan('temporal/ns', 0), 0);
  } finally {
    await cleanup();
  }
});

test('encryption runs first: stored blobs hold ciphertext only', async () => {
  const { storage, root, cleanup } = await setup();
  try {
    const converter = createDataConverter({
      keyRing: new KeyRing({ current: { id: 'k', key: randomBytes(32) } }),
      claimCheck: { storage, namespace: 'ns', thresholdBytes: threshold },
    });
    const canary = 'CANARY-'.repeat(1000);
    let payloads = [defaultPayloadConverter.toPayload(canary)!];
    for (const codec of converter.payloadCodecs!) {
      payloads = await codec.encode(payloads);
    }
    assert.equal(
      Buffer.from(payloads[0]!.metadata!['encoding']!).toString(),
      'offscreen/claim-v1',
    );
    const { sha256 } = JSON.parse(Buffer.from(payloads[0]!.data!).toString());
    const blob = Buffer.from(
      await storage.get(`temporal/ns/${sha256}`, 1 << 20),
    );
    assert.ok(!blob.includes('CANARY'));
    for (const codec of [...converter.payloadCodecs!].reverse()) {
      payloads = await codec.decode(payloads);
    }
    assert.equal(defaultPayloadConverter.fromPayload(payloads[0]!), canary);
    // lifecycle emulation: swept blob makes history undecodable
    const aged = new Date(Date.now() - 20 * 86_400_000);
    await utimes(join(root, 'temporal', 'ns', sha256), aged, aged);
    assert.equal(
      await storage.sweepOlderThan('temporal/ns', 10 * 86_400_000),
      1,
    );
  } finally {
    await cleanup();
  }
});

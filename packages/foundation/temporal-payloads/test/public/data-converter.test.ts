import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  defaultPayloadConverter,
  type FailureConverter,
} from '@temporalio/common';
import {
  decodeFailure,
  encode,
  encodeFailure,
} from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import proto from '@temporalio/proto';
import {
  createDataConverter,
  failureConverterPath,
  KeyRing,
} from '@offscreen/temporal-payloads';
import { must } from '../fixtures/must.js';
import {
  canary,
  keyA,
  PayloadMessage,
  sized,
  text,
} from '../fixtures/payloads.js';
import { recordingStorage } from '../fixtures/storage.js';

// Post-build check of the assembled converter through the package's own export map.

const isFailureConverter = (value: unknown): value is FailureConverter =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'errorToFailure') === 'function' &&
  typeof Reflect.get(value, 'failureToError') === 'function';

function setup() {
  const memory = recordingStorage();
  const converter = createDataConverter({
    keyRing: new KeyRing({ current: keyA }),
    claimCheck: { storage: memory.storage, namespace: 'ns' },
  });
  return { ...memory, converter, codecs: converter.payloadCodecs ?? [] };
}

test('TP-8 failure messages and stack traces are encrypted and decode back exactly', async () => {
  const { converter, codecs } = setup();
  assert.equal(converter.failureConverterPath, failureConverterPath);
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

test('TP-15 the converter encrypts before storing, so object storage only receives ciphertext', async () => {
  const { codecs, memory, calls } = setup();
  // Larger than the claim threshold.
  await encode(codecs, [sized(262_144)]);
  assert.equal(calls.keys.length, 1);
  for (const key of calls.keys) {
    assert.ok(key.startsWith('temporal/ns/'));
    const bytes = await memory.get(key, 524_288);
    const stored = PayloadMessage.decode(bytes);
    assert.equal(text(stored.metadata.encoding), 'binary/encrypted');
    assert.equal(text(stored.metadata['encryption-key-id']), 'key-a');
    assert.ok(!Buffer.from(bytes).includes(canary));
  }
});

test('TP-16 createDataConverter refuses an invalid namespace before any I/O', () => {
  const { storage, calls } = recordingStorage();
  assert.throws(() =>
    createDataConverter({
      keyRing: new KeyRing({ current: keyA }),
      claimCheck: { storage, namespace: 'a/b' },
    }),
  );
  assert.equal(calls.puts + calls.readLimits.length, 0);
});

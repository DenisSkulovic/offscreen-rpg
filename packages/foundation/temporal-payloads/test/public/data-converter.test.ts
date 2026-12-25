import {
  createDataConverter,
  failureConverterPath,
  KeyRing,
} from '@offscreen/temporal-payloads';
import { defaultPayloadConverter } from '@temporalio/common';
import type { FailureConverter } from '@temporalio/common';
import {
  decodeFailure,
  encode,
  encodeFailure,
} from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import proto from '@temporalio/proto';
import { expect, test } from 'vitest';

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

function setup() {
  const recording = recordingStorage();
  const converter = createDataConverter({
    keyRing: new KeyRing({ current: keyA }),
    claimCheck: { storage: recording.storage, namespace: 'ns' },
  });
  return { ...recording, converter, codecs: converter.payloadCodecs ?? [] };
}

function isFailureConverter(value: unknown): value is FailureConverter {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'errorToFailure') === 'function' &&
    typeof Reflect.get(value, 'failureToError') === 'function'
  );
}

/** Loads the converter by path, as a Worker does. */
async function loadFailureConverter(path: string): Promise<FailureConverter> {
  const loaded = (await import(path)) as unknown;
  const found: unknown = Reflect.get(Object(loaded), 'failureConverter');
  if (!isFailureConverter(found)) {
    throw new Error('the module exports no failureConverter');
  }
  return found;
}

test('TP-8 failure messages and stack traces are encrypted and decode back exactly', async () => {
  const { converter, codecs } = setup();
  const path = must(converter.failureConverterPath, 'failure converter path');
  const failureConverter = await loadFailureConverter(path);
  const error = new Error(`failed on ${canary}`);
  const failure = failureConverter.errorToFailure(
    error,
    defaultPayloadConverter,
  );

  const encoded = await encodeFailure(codecs, failure);

  const wire = Buffer.from(
    proto.temporal.api.failure.v1.Failure.encode(encoded).finish(),
  );
  const decoded = failureConverter.failureToError(
    await decodeFailure(codecs, encoded),
    defaultPayloadConverter,
  );
  expect(path).toBe(failureConverterPath);
  expect(wire.toString('latin1')).not.toContain(canary);
  expect([decoded.message, decoded.stack]).toStrictEqual([
    error.message,
    error.stack,
  ]);
});

test('TP-15 the converter encrypts before storing, so object storage only receives ciphertext', async () => {
  const { codecs, memory, calls } = setup();

  // Larger than the claim threshold.
  await encode(codecs, [sized(262_144)]);

  const key = must(calls.keys[0]);
  const bytes = await memory.get(key, 524_288);
  const stored = PayloadMessage.decode(bytes);
  expect(calls.keys).toHaveLength(1);
  expect(key).toMatch(/^temporal\/ns\//);
  expect(text(stored.metadata.encoding)).toBe('binary/encrypted');
  expect(text(stored.metadata['encryption-key-id'])).toBe('key-a');
  expect(Buffer.from(bytes).toString('latin1')).not.toContain(canary);
});

test('TP-16 createDataConverter refuses an invalid namespace before any I/O', () => {
  const { storage, calls } = recordingStorage();
  const keyRing = new KeyRing({ current: keyA });

  expect(() =>
    createDataConverter({
      keyRing,
      claimCheck: { storage, namespace: 'a/b' },
    }),
  ).toThrow('Claim check namespace must be 1-128 characters of [A-Za-z0-9._-]');
  expect(calls.puts + calls.readLimits.length).toBe(0);
});

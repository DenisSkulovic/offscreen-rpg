// The largest object storage takes, encrypted for real: 32 MiB, too slow for a unit test.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { encode } from '@temporalio/common/lib/internal-non-workflow/codec-helpers.js';
import { maximumObjectBytes } from '@offscreen/object-storage';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createDataConverter, KeyRing } from '../../dist/index.js';
import { PayloadTooLargeError } from '../../dist/payload.errors.js';

test('TP-14 TP-22 a payload over the object ceiling fails with non-retryable PayloadTooLargeError before any write', async (t) => {
  const storage = new MemoryObjectStorage();
  const put = t.mock.method(storage, 'putIfAbsent');
  const { payloadCodecs = [] } = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'a', key: randomBytes(32) } }),
    claimCheck: { storage, namespace: 'ns' },
  });
  await assert.rejects(
    encode(payloadCodecs, [
      {
        metadata: { encoding: Buffer.from('binary/plain') },
        data: Buffer.alloc(maximumObjectBytes + 1, 0x61),
      },
    ]),
    (error) =>
      error instanceof PayloadTooLargeError &&
      error.nonRetryable === true &&
      error.type === 'PayloadTooLargeError',
  );
  assert.equal(put.mock.callCount(), 0);
});

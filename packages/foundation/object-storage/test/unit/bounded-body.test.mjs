import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectStorageError, readBoundedBody } from '../../dist/index.js';

test('bounded body stops streams without SDK whole-body transforms', async () => {
  let transformedString = false;
  let transformedBytes = false;
  let iteratorCleaned = false;
  let chunksConsumed = 0;

  const body = {
    transformToString() {
      transformedString = true;
      return Promise.resolve('x'.repeat(1000));
    },
    transformToByteArray() {
      transformedBytes = true;
      return Promise.resolve(new Uint8Array(1000));
    },
    async *[Symbol.asyncIterator]() {
      try {
        chunksConsumed += 1;
        yield new Uint8Array([1, 2, 3]);
        chunksConsumed += 1;
        yield new Uint8Array([4, 5, 6, 7]);
        chunksConsumed += 1;
        yield new Uint8Array([8, 9]);
      } finally {
        iteratorCleaned = true;
      }
    },
  };

  await assert.rejects(
    () => readBoundedBody(body, 5),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'too-large',
  );
  assert.equal(transformedString, false);
  assert.equal(transformedBytes, false);
  assert.equal(iteratorCleaned, true);
  assert.equal(chunksConsumed, 2, 'must not consume a third chunk after oversize');

  const exact = await readBoundedBody(new Uint8Array([9, 8, 7]), 3);
  assert.deepEqual(exact, new Uint8Array([9, 8, 7]));
  await assert.rejects(
    () => readBoundedBody('abcdef', 3),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'too-large',
  );

  let pullCount = 0;
  let cancelInvoked = false;
  const stream = new ReadableStream({
    pull(controller) {
      pullCount += 1;
      if (pullCount === 1) {
        controller.enqueue(new Uint8Array([1, 2]));
      } else if (pullCount === 2) {
        controller.enqueue(new Uint8Array([3, 4, 5]));
      }
    },
    cancel() {
      cancelInvoked = true;
    },
  });
  await assert.rejects(
    () => readBoundedBody(stream, 3),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'too-large',
  );
  assert.equal(cancelInvoked, true);
  assert.equal(pullCount, 2, 'must not pull a third chunk after oversize');
});
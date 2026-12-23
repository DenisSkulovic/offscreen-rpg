import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failure } from '../test/fixtures/failure.js';
import { httpStatus, isNoSuchKey } from './s3-error.rules.js';

test('OBJ-18 only NoSuchKey answered with 404 says the key does not exist', () => {
  assert.equal(isNoSuchKey(failure('NoSuchKey', 404)), true);
  for (const thrown of [
    failure('NoSuchBucket', 404),
    failure('NotFound', 404),
    failure('NoSuchKey', 403),
    failure('AccessDenied', 403),
    failure('InternalError', 500),
    failure('NoSuchKey', undefined),
    'NoSuchKey',
    null,
    undefined,
    {
      name: 'NoSuchKey',
      get $metadata(): never {
        throw new Error('hostile');
      },
    },
  ]) {
    assert.equal(isNoSuchKey(thrown), false);
  }
});

test('OBJ-11 the status of a failure is the number the store answered with, if any', () => {
  assert.equal(httpStatus(failure('PreconditionFailed', 412)), 412);
  for (const thrown of [
    { $metadata: { httpStatusCode: '412' } },
    { $metadata: null },
    new Error('plain'),
    412,
    null,
  ]) {
    assert.equal(httpStatus(thrown), undefined);
  }
});

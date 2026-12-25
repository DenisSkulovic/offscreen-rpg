import { expect, test } from 'vitest';

import { failure } from '../test/fixtures/failure.js';
import { httpStatus, isNoSuchKey } from './s3-error.rules.js';

test('OBJ-18 NoSuchKey answered with 404 says the key does not exist', () => {
  const absent = isNoSuchKey(failure('NoSuchKey', 404));

  expect(absent).toBe(true);
});

test.each([
  { thrown: 'NoSuchBucket 404', error: failure('NoSuchBucket', 404) },
  { thrown: 'NotFound 404', error: failure('NotFound', 404) },
  { thrown: 'NoSuchKey 403', error: failure('NoSuchKey', 403) },
  { thrown: 'AccessDenied 403', error: failure('AccessDenied', 403) },
  { thrown: 'InternalError 500', error: failure('InternalError', 500) },
  {
    thrown: 'NoSuchKey without a status',
    error: failure('NoSuchKey', undefined),
  },
  { thrown: 'a string', error: 'NoSuchKey' },
  { thrown: 'null', error: null },
  { thrown: 'undefined', error: undefined },
  {
    thrown: 'an error whose status cannot be read',
    error: {
      name: 'NoSuchKey',
      get $metadata(): never {
        throw new Error('hostile');
      },
    },
  },
])('OBJ-18 $thrown does not say the key is absent', ({ error }) => {
  const absent = isNoSuchKey(error);

  expect(absent).toBe(false);
});

test('OBJ-11 the status of a failure is the number the store answered with', () => {
  const status = httpStatus(failure('PreconditionFailed', 412));

  expect(status).toBe(412);
});

test.each([
  {
    thrown: 'a status that is text',
    error: { $metadata: { httpStatusCode: '412' } },
  },
  { thrown: 'null metadata', error: { $metadata: null } },
  { thrown: 'a plain error', error: new Error('plain') },
  { thrown: 'a number', error: 412 },
  { thrown: 'null', error: null },
])('OBJ-11 $thrown has no status', ({ error }) => {
  const status = httpStatus(error);

  expect(status).toBeUndefined();
});

import { expect, test } from 'vitest';

import { storageError } from '../test/fixtures/storage-error.js';
import {
  assertNotAborted,
  assertObject,
  assertObjectKey,
  assertReadLimit,
  assertStorageNames,
  declaredLength,
  isObjectKey,
  toStoredKey,
  toUnavailableError,
} from './object-storage.rules.js';

const CEILING = 32 * 1024 * 1024;
/** The longest key that the prefix `p` leaves within 1024 bytes. */
const LONGEST = 'a'.repeat(1022);

test.each([
  { key: '' },
  { key: '/a' },
  { key: 'a/' },
  { key: 'a//b' },
  { key: 'a/./b' },
  { key: 'a/../b' },
  { key: '..' },
  { key: '.' },
  { key: 'a\\b' },
  { key: 'é' },
  { key: 'a b' },
  { key: 'a'.repeat(1025) },
  { key: 'a?b' },
  { key: 'a#b' },
  { key: 'a%20b' },
  { key: 'a+b' },
  { key: 'a&b' },
  { key: 'a{b}' },
  { key: 'a~b' },
])('OBJ-7 OBJ-9 the key "$key" is an invalid key', ({ key }) => {
  expect(() => {
    assertObjectKey(key);
  }).toThrow(expect.objectContaining(storageError('invalid-key')));
  expect(isObjectKey(key)).toBe(false);
});

test.each([
  { key: 'a'.repeat(1024) },
  { key: "A-z_0.9!*'()/x" },
  { key: '...' },
])('OBJ-7 OBJ-9 the key "$key" is a valid key', ({ key }) => {
  assertObjectKey(key);

  expect(isObjectKey(key)).toBe(true);
});

test('OBJ-14 OBJ-30 bytes of exactly the 32 MiB ceiling are accepted', () => {
  const bytes = new Uint8Array(CEILING);

  assertObject(bytes, 'text/plain');
});

test('OBJ-14 OBJ-30 one byte over the ceiling is too-large', () => {
  const bytes = new Uint8Array(CEILING + 1);

  expect(() => {
    assertObject(bytes, 'text/plain');
  }).toThrow(expect.objectContaining(storageError('too-large')));
});

test.each([
  {
    input: 'text in place of bytes',
    bytes: 'text',
    contentType: 'text/plain',
    message: 'Object bytes must be a Uint8Array',
  },
  {
    input: 'an empty content type',
    bytes: new Uint8Array(1),
    contentType: '',
    message: 'Object content type is required',
  },
  {
    input: 'a blank content type',
    bytes: new Uint8Array(1),
    contentType: '  ',
    message: 'Object content type is required',
  },
  {
    input: 'no content type',
    bytes: new Uint8Array(1),
    contentType: undefined,
    message: 'Object content type is required',
  },
])('OBJ-15 $input is a TypeError', ({ bytes, contentType, message }) => {
  expect(() => {
    Reflect.apply(assertObject, undefined, [bytes, contentType]);
  }).toThrow(expect.objectContaining({ name: 'TypeError', message }));
});

test.each([{ limit: 1 }, { limit: CEILING }])(
  'OBJ-20 a read limit of $limit is accepted',
  ({ limit }) => {
    assertReadLimit(limit);
  },
);

test.each([
  { limit: 0 },
  { limit: -1 },
  { limit: 1.5 },
  { limit: Number.NaN },
  { limit: '8' },
  { limit: CEILING + 1 },
])('OBJ-20 a read limit of $limit is a RangeError', ({ limit }) => {
  expect(() => {
    Reflect.apply(assertReadLimit, undefined, [limit]);
  }).toThrow(
    expect.objectContaining({
      name: 'RangeError',
      message: 'Read limit must be an integer from 1 to 33554432',
    }),
  );
});

test.each([{ declared: undefined }, { declared: 0 }, { declared: 8 }])(
  'OBJ-17 OBJ-19 a declared length of $declared is accepted under a limit of 8',
  ({ declared }) => {
    const length = declaredLength(declared, 8);

    expect(length).toBe(declared);
  },
);

test('OBJ-17 a declared length over the read limit is too-large', () => {
  expect(() => declaredLength(9, 8)).toThrow(
    expect.objectContaining(storageError('too-large')),
  );
});

test.each([
  { declared: -1 },
  { declared: 1.5 },
  { declared: Number.NaN },
  { declared: '4' },
  { declared: null },
  { declared: Number.MAX_SAFE_INTEGER + 2 },
])('OBJ-19 a declared length of $declared is unavailable', ({ declared }) => {
  expect(() => declaredLength(declared, 1024)).toThrow(
    expect.objectContaining(storageError('unavailable')),
  );
});

test.each([
  { given: 'no signal', signal: undefined },
  { given: 'a signal not aborted', signal: new AbortController().signal },
])('OBJ-21 $given refuses nothing', ({ signal }) => {
  assertNotAborted(signal);
});

test('OBJ-21 an aborted signal is unavailable with its reason as the cause', () => {
  const reason = new Error('stop');
  const signal = AbortSignal.abort(reason);

  expect(() => {
    assertNotAborted(signal);
  }).toThrow(
    expect.objectContaining({
      ...storageError('unavailable'),
      cause: reason,
    }),
  );
});

test('OBJ-25 OBJ-43 an unreadable body is unavailable with the reason as the cause', () => {
  const error = toUnavailableError('invalid-body-chunk');

  expect(error).toMatchObject({
    ...storageError('unavailable'),
    cause: { name: 'Error', message: 'invalid-body-chunk' },
  });
});

test.each([
  { bucket: '' },
  { bucket: ' bucket ' },
  { bucket: 'ab' },
  { bucket: 'a'.repeat(64) },
  { bucket: 'Bucket' },
  { bucket: 'my_bucket' },
  { bucket: '-bucket' },
  { bucket: 'bucket-' },
  { bucket: 'my/bucket' },
])('OBJ-6 the bucket name "$bucket" is refused', ({ bucket }) => {
  expect(() => {
    assertStorageNames(bucket, undefined);
  }).toThrow(
    expect.objectContaining({
      name: 'TypeError',
      message: 'S3 object storage bucket name is invalid',
    }),
  );
});

test.each([
  { prefix: 'tenant/' },
  { prefix: ' tenant' },
  { prefix: '///' },
  { prefix: 'a//b' },
  { prefix: 'a b' },
  { prefix: '' },
])('OBJ-6 OBJ-7 the prefix "$prefix" is refused', ({ prefix }) => {
  expect(() => {
    assertStorageNames('bucket', prefix);
  }).toThrow(
    expect.objectContaining({
      name: 'TypeError',
      message: 'S3 object storage prefix is invalid',
    }),
  );
});

test.each([
  { bucket: 'abc', prefix: undefined },
  { bucket: 'a'.repeat(63), prefix: undefined },
  { bucket: 'my.bucket-1', prefix: 'a/b' },
])(
  'OBJ-6 the bucket "$bucket" with the prefix $prefix is accepted',
  ({ bucket, prefix }) => {
    assertStorageNames(bucket, prefix);
  },
);

test.each([
  { key: 'k/1', prefix: undefined, stored: 'k/1' },
  { key: 'k/1', prefix: 'tenant/a', stored: 'tenant/a/k/1' },
  { key: LONGEST, prefix: 'p', stored: `p/${LONGEST}` },
])(
  'OBJ-8 OBJ-9 the key "$key" with the prefix $prefix is stored as "$stored"',
  ({ key, prefix, stored }) => {
    const storedKey = toStoredKey(key, prefix);

    expect(storedKey).toBe(stored);
  },
);

test.each([
  { key: '' },
  { key: 'a/../b' },
  { key: 'é' },
  { key: `${LONGEST}a` },
])(
  'OBJ-9 the key "$key" under a prefix is an invalid key to store',
  ({ key }) => {
    expect(() => toStoredKey(key, 'p')).toThrow(
      expect.objectContaining(storageError('invalid-key')),
    );
  },
);

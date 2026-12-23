import assert from 'node:assert/strict';
import { test } from 'node:test';
import { code } from '../test/fixtures/code.js';
import {
  assertNotAborted,
  assertObject,
  assertObjectKey,
  assertReadLimit,
  declaredLength,
  isObjectKey,
  toUnavailableError,
} from './object-storage.rules.js';

const ceiling = 32 * 1024 * 1024;

test('OBJ-7 OBJ-9 a key that is not S3 safe segments joined by / is an invalid key', () => {
  for (const key of [
    '',
    '/a',
    'a/',
    'a//b',
    'a/./b',
    'a/../b',
    '..',
    '.',
    'a\\b',
    'é',
    'a b',
    'a'.repeat(1025),
  ]) {
    assert.throws(
      () => {
        assertObjectKey(key);
      },
      code('invalid-key'),
      key,
    );
    assert.equal(isObjectKey(key), false, key);
  }
  assertObjectKey('a'.repeat(1024));
});

test('OBJ-7 OBJ-9 a segment with a character outside the S3 safe set is an invalid key', () => {
  for (const key of ['a?b', 'a#b', 'a%20b', 'a+b', 'a&b', 'a{b}', 'a~b']) {
    assert.throws(
      () => {
        assertObjectKey(key);
      },
      code('invalid-key'),
      key,
    );
  }
  assertObjectKey("A-z_0.9!*'()/x");
  assertObjectKey('...');
});

test('OBJ-14 OBJ-30 bytes up to the 32 MiB ceiling are accepted, one more is too-large', () => {
  assertObject(new Uint8Array(ceiling), 'text/plain');
  assert.throws(() => {
    assertObject(new Uint8Array(ceiling + 1), 'text/plain');
  }, code('too-large'));
});

test('OBJ-15 non-bytes and an empty or non-string content type are a TypeError', () => {
  const refused: unknown[][] = [
    ['text', 'text/plain'],
    [new Uint8Array(1), ''],
    [new Uint8Array(1), '  '],
    [new Uint8Array(1), undefined],
  ];
  for (const input of refused) {
    assert.throws(
      () => {
        Reflect.apply(assertObject, undefined, input);
      },
      TypeError,
      String(input[1]),
    );
  }
});

test('OBJ-20 a read limit is an integer from 1 to the ceiling, else a RangeError', () => {
  assertReadLimit(1);
  assertReadLimit(ceiling);
  for (const bad of [0, -1, 1.5, Number.NaN, '8', ceiling + 1]) {
    assert.throws(
      () => {
        Reflect.apply(assertReadLimit, undefined, [bad]);
      },
      RangeError,
      String(bad),
    );
  }
});

test('OBJ-17 OBJ-19 a declared length is absent or an integer from 0 to the read limit', () => {
  assert.equal(declaredLength(undefined, 8), undefined);
  assert.equal(declaredLength(0, 8), 0);
  assert.equal(declaredLength(8, 8), 8);
  assert.throws(() => declaredLength(9, 8), code('too-large'));
  for (const bad of [
    -1,
    1.5,
    Number.NaN,
    '4',
    null,
    Number.MAX_SAFE_INTEGER + 2,
  ]) {
    assert.throws(
      () => declaredLength(bad, 1024),
      code('unavailable'),
      String(bad),
    );
  }
});

test('OBJ-21 an aborted signal is unavailable with its reason as the cause', () => {
  assertNotAborted(undefined);
  assertNotAborted(new AbortController().signal);
  const reason = new Error('stop');
  assert.throws(
    () => {
      assertNotAborted(AbortSignal.abort(reason));
    },
    (error: unknown) =>
      code('unavailable')(error) &&
      error instanceof Error &&
      error.cause === reason,
  );
});

test('OBJ-25 an unreadable body is unavailable with the reason as the cause', () => {
  const error = toUnavailableError('invalid-body-chunk');
  assert.equal(error.code, 'unavailable');
  assert.ok(error.cause instanceof Error);
  assert.equal(error.cause.message, 'invalid-body-chunk');
});

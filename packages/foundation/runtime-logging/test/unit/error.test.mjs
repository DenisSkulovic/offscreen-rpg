import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyRuntimeError,
  normalizeRuntimeErrorKind,
  RUNTIME_ERROR_KINDS,
} from '../../dist/error.js';

test('normalizeRuntimeErrorKind accepts vocabulary members only', () => {
  for (const kind of RUNTIME_ERROR_KINDS) {
    assert.equal(normalizeRuntimeErrorKind(kind), kind);
  }
  assert.equal(normalizeRuntimeErrorKind('NotARealKind'), 'UnknownError');
  assert.equal(normalizeRuntimeErrorKind(12), 'UnknownError');
});

test('classifyRuntimeError never throws and never reads secret fields', () => {
  const secret = 'plant-secret-token-value';
  const error = new TypeError(secret);
  Object.defineProperty(error, 'message', {
    get() {
      throw new Error('must-not-read-message');
    },
  });
  Object.defineProperty(error, 'stack', {
    get() {
      throw new Error('must-not-read-stack');
    },
  });
  assert.equal(classifyRuntimeError(error), 'TypeError');
});

test('classifyRuntimeError rejects proxies without invoking traps', () => {
  let trapCalled = false;
  const target = new Error('hidden');
  const proxy = new Proxy(target, {
    get(object, key) {
      trapCalled = true;
      return Reflect.get(object, key);
    },
  });
  assert.equal(classifyRuntimeError(proxy), 'UnknownError');
  assert.equal(trapCalled, false);
});

test('classifyRuntimeError uses prototype identity when name is absent', () => {
  const range = new RangeError('x');
  delete range.name;
  assert.equal(classifyRuntimeError(range), 'RangeError');
});

test('classifyRuntimeError returns UnknownError for accessors on name', () => {
  const error = new Error('x');
  Object.defineProperty(error, 'name', {
    get() {
      return 'TypeError';
    },
  });
  assert.equal(classifyRuntimeError(error), 'UnknownError');
});
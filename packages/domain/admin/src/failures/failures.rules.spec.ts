import assert from 'node:assert/strict';
import { test } from 'vitest';
import { errorCode } from './failures.rules.js';

const wrapped = (error: unknown, layers: number): unknown =>
  layers === 0 ? error : { cause: wrapped(error, layers - 1) };

test('AD-31 the code of an error or of its second cause is logged, and no deeper one', () => {
  assert.equal(errorCode({ code: '57014' }), '57014');
  assert.equal(errorCode(wrapped({ code: '08006' }, 2)), '08006');
  assert.equal(errorCode(wrapped({ code: '08006' }, 3)), 'unknown');
});

test('AD-31 only a short plain code is logged, never text in its place', () => {
  assert.equal(errorCode({ code: 'A'.repeat(32) }), 'A'.repeat(32));
  for (const code of [
    'A'.repeat(33),
    'password is hunter2',
    'a-b',
    '',
    57014,
  ]) {
    assert.equal(errorCode({ code }), 'unknown', String(code));
  }
  for (const error of [new Error('secret SQL'), 'ECONNREFUSED', null, 7]) {
    assert.equal(errorCode(error), 'unknown');
  }
  // A code that is not plain text still leaves the cause's.
  assert.equal(
    errorCode({ code: 'no such', cause: { code: '42501' } }),
    '42501',
  );
});

test('AD-72 a connection that could not be had is logged by the code of its reason', () => {
  const none = (reason: unknown) => ({ code: 'NO_CONNECTION', cause: reason });

  assert.equal(errorCode(wrapped(none({ code: '28P01' }), 1)), '28P01');
  assert.equal(errorCode(none({ code: 'ECONNREFUSED' })), 'ECONNREFUSED');
  // No free connection in time has no code of its own.
  assert.equal(errorCode(none(new Error('timeout'))), 'NO_CONNECTION');
});

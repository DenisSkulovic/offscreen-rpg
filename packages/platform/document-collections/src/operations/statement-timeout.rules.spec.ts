import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  errorField,
  isStatementTimeout,
  QUERY_CANCELED,
} from './statement-timeout.rules.js';

const canceled = () => ({ code: '57014' });

test('DC-78 a canceled statement is recognised through a chain of causes of bounded length', () => {
  assert.equal(QUERY_CANCELED, '57014');
  assert.equal(isStatementTimeout(canceled()), true);
  let deep: object = canceled();
  for (let wraps = 1; wraps <= 4; wraps += 1) {
    deep = { cause: deep };
    assert.equal(isStatementTimeout(deep), true, String(wraps));
  }
  assert.equal(isStatementTimeout({ cause: deep }), false);
  for (const other of [{ code: '40001' }, new Error('x'), null, '57014']) {
    assert.equal(isStatementTimeout(other), false);
  }
});

test('DC-78 a field of a thrown value that is not an object is undefined', () => {
  assert.equal(errorField({ code: 'x' }, 'code'), 'x');
  assert.equal(errorField('text', 'length'), undefined);
  assert.equal(errorField(null, 'code'), undefined);
});

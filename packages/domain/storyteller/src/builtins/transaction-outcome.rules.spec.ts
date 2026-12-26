import assert from 'node:assert/strict';
import { test } from 'vitest';
import { TransactionRollbackError } from 'drizzle-orm';
import {
  sqlstateOf,
  transactionFailure,
  withSqlstate,
} from './transaction-outcome.rules.js';

const failed = (code: unknown, message = 'secret query') =>
  Object.assign(new Error(message), { code });
const wrapped = (cause: Error) => new Error('wrapped', { cause });

test('STL-26 STL-73 the SQLSTATE is found through up to two wrappings, and nothing that is not one', () => {
  assert.equal(sqlstateOf(failed('55P03')), '55P03');
  assert.equal(sqlstateOf(wrapped(wrapped(failed('08006')))), '08006');
  assert.equal(
    sqlstateOf(wrapped(wrapped(wrapped(failed('08006'))))),
    undefined,
  );
  for (const code of ['ECONNRESET', '0800', '08p06', 8006, undefined]) {
    assert.equal(sqlstateOf(failed(code)), undefined, String(code));
  }
  assert.equal(sqlstateOf({ code: '55P03' }), undefined);
  assert.deepEqual(withSqlstate({ a: 1 }, failed('55P03')), {
    a: 1,
    sqlstate: '55P03',
  });
  assert.deepEqual(withSqlstate({ a: 1 }, new Error('x')), { a: 1 });
});

test('STL-26 STL-73 work that never completed is settled as before-commit, without the message', () => {
  assert.deepEqual(transactionFailure(failed('40001'), false), {
    settled: true,
    failure: { phase: 'before-commit', sqlstate: '40001' },
  });
});

test('STL-26 a COMMIT the server answers with a rollback is settled: nothing was published', () => {
  assert.deepEqual(transactionFailure(new TransactionRollbackError(), true), {
    settled: true,
    failure: { phase: 'rolled-back' },
  });
});

test('STL-26 a failure around COMMIT without an answer is unknown', () => {
  assert.deepEqual(transactionFailure(failed('08006'), true), {
    settled: false,
    failure: { phase: 'commit', sqlstate: '08006' },
  });
});

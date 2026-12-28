import assert from 'node:assert/strict';
import { test } from 'vitest';
import { TransactionRollbackError } from 'drizzle-orm';
import {
  transactionFailure,
  withSqlstate,
} from './transaction-outcome.rules.js';

/** A refusal of the server, as db hands it on. */
const failed = (code: string, message = 'secret query') =>
  Object.assign(new Error(message), { code, severity: 'ERROR' });
const wrapped = (cause: Error) => new Error('wrapped', { cause });

test('STL-26 STL-73 the SQLSTATE is the one db reports, and only the server has one', () => {
  assert.deepEqual(withSqlstate({ a: 1 }, wrapped(failed('55P03'))), {
    a: 1,
    sqlstate: '55P03',
  });
  assert.deepEqual(
    withSqlstate({ a: 1 }, Object.assign(new Error('x'), { code: '55P03' })),
    { a: 1 },
  );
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertActive,
  denied,
  FinanceLock,
  financeTransaction,
  Rollback,
} from '../../src/composition/finance.js';
import type { Db, Tx } from '../../src/db/queries.js';

const fakeTx = (): Tx =>
  ({ execute: async () => ({ rows: [] }) }) as unknown as Tx;

/** A fake native client: the callback result is returned unless `commitError` is set. */
const fakeDb = (commitError?: unknown): Db =>
  ({
    transaction: async (work: (tx: Tx) => Promise<unknown>) => {
      const value = await work(fakeTx());
      if (commitError !== undefined) {
        throw commitError;
      }
      return value;
    },
  }) as unknown as Db;

test('committed: returns the body value', async () => {
  const result = await financeTransaction(fakeDb(), async () => 7);
  assert.deepEqual(result, { status: 'committed', value: 7 });
});

test('failed commit after the body is commitUnknown', async () => {
  const result = await financeTransaction(
    fakeDb(Object.assign(new Error('lost'), { code: '08006' })),
    async () => 7,
  );
  assert.deepEqual(result, { status: 'commitUnknown' });
});

test('typed Rollback returns its outcome', async () => {
  const refusal = await financeTransaction(fakeDb(), async () => {
    throw new Rollback(denied('rule_headroom'));
  });
  assert.deepEqual(refusal, denied('rule_headroom'));
  const conflict = await financeTransaction(fakeDb(), async () => {
    throw new Rollback({ status: 'conflict' });
  });
  assert.deepEqual(conflict, { status: 'conflict' });
});

test('a database code before the body ends denies transaction_failed', async () => {
  const result = await financeTransaction(fakeDb(), async () => {
    throw Object.assign(new Error('timeout'), { code: '55P03' });
  });
  assert.deepEqual(result, denied('transaction_failed'));
});

test('a plain caller error is rethrown', async () => {
  await assert.rejects(
    financeTransaction(fakeDb(), async () => {
      throw new Error('caller defect');
    }),
    /caller defect/,
  );
});

test('the handle is active inside the body for its own tx only', async () => {
  let seenTx: Tx | undefined;
  const result = await financeTransaction(fakeDb(), async (tx, fin) => {
    seenTx = tx;
    assertActive(fin, tx);
    assert.throws(() => assertActive(fin, fakeTx()), /FINANCE_HANDLE_REFUSED/);
    return 1;
  });
  assert.equal(result.status, 'committed');
  assert.ok(seenTx);
});

test('a retained handle is refused after the body returns or throws', async () => {
  let kept: FinanceLock | undefined;
  let keptTx: Tx | undefined;
  await financeTransaction(fakeDb(), async (tx, fin) => {
    kept = fin;
    keptTx = tx;
    return 1;
  });
  assert.ok(kept && keptTx);
  assert.throws(() => assertActive(kept, keptTx!), /FINANCE_HANDLE_REFUSED/);

  let thrown: FinanceLock | undefined;
  let thrownTx: Tx | undefined;
  await financeTransaction(fakeDb(), async (tx, fin) => {
    thrown = fin;
    thrownTx = tx;
    throw new Rollback({ status: 'conflict' });
  });
  assert.ok(thrown && thrownTx);
  assert.throws(
    () => assertActive(thrown, thrownTx!),
    /FINANCE_HANDLE_REFUSED/,
  );
});

test('forged handles are refused', async () => {
  const tx = fakeTx();
  assert.throws(
    () => assertActive(Object.create(FinanceLock.prototype), tx),
    /FINANCE_HANDLE_REFUSED/,
  );
  assert.throws(() => assertActive({}, tx), /FINANCE_HANDLE_REFUSED/);
  assert.throws(() => assertActive(undefined, tx), /FINANCE_HANDLE_REFUSED/);
  // The constructor is closed to everyone but the module.
  assert.throws(
    () =>
      new (FinanceLock as unknown as new (s: symbol, t: Tx) => unknown)(
        Symbol('x'),
        tx,
      ),
    /FINANCE_HANDLE_REFUSED/,
  );
});

test('committed handle state is set only after the transaction resolves', async () => {
  let inside = true;
  let kept: FinanceLock | undefined;
  await financeTransaction(fakeDb(), async (_tx, fin) => {
    kept = fin;
    inside = FinanceLock.isCommitted(fin);
    return 1;
  });
  assert.equal(inside, false);
  assert.equal(FinanceLock.isCommitted(kept), true);

  let unknown: FinanceLock | undefined;
  await financeTransaction(fakeDb(new Error('lost')), async (_tx, fin) => {
    unknown = fin;
    return 1;
  });
  assert.equal(FinanceLock.isCommitted(unknown), false);
});

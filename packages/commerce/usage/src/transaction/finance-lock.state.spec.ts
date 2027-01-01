import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { FinanceLock } from './finance-lock.state.js';
import { PayerNotHeld } from './payer.errors.js';

const OUTSIDE = 'Usage call outside its financeTransaction';

test('USG-44 the proof holds for its own transaction', async () => {
  const { db } = scriptedDatabase();

  const holding = db.transaction((tx) => {
    FinanceLock.open(tx, []).assertHolds(tx);
    return Promise.resolve('held');
  });

  await expect(holding).resolves.toBe('held');
});

test('USG-44 the proof does not hold for another transaction', async () => {
  const { db } = scriptedDatabase();
  const other = scriptedDatabase().db;

  const using = db.transaction((tx) =>
    other.transaction((another) => {
      FinanceLock.open(tx, []).assertHolds(another);
      return Promise.resolve();
    }),
  );

  await expect(using).rejects.toThrow(OUTSIDE);
});

test('USG-44 the proof no longer holds once it is closed', async () => {
  const { db } = scriptedDatabase();

  const using = db.transaction((tx) => {
    const proof = FinanceLock.open(tx, []);
    FinanceLock.close(proof);
    proof.assertHolds(tx);
    return Promise.resolve();
  });

  await expect(using).rejects.toThrow(OUTSIDE);
});

test('USG-303 the proof holds for each payer whose row is held, and for no other', async () => {
  const { db } = scriptedDatabase();

  const using = db.transaction((tx) => {
    const proof = FinanceLock.open(tx, ['account-1', 'account-2']);
    proof.assertHoldsPayer('account-1');
    proof.assertHoldsPayer('account-2');
    proof.assertHoldsPayer('account-3');
    return Promise.resolve();
  });

  await expect(using).rejects.toStrictEqual(new PayerNotHeld('account-3'));
});

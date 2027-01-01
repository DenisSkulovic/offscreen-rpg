import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import type { Movement } from '../allowance/meters/movement.rules.js';
import { FinanceLock } from './finance-lock.state.js';
import { PayerNotHeld } from './payer.errors.js';

const OUTSIDE = 'Usage call outside its financeTransaction';

function makeMovement(settled: bigint): Movement {
  return {
    op: {
      id: 'operation-1',
      mode: 'scripted',
      accountId: 'account-1',
      openedDay: '2026-06-01',
    },
    route: { source: 'llm', provider: 'openrouter', item: 'model' },
    settled,
  };
}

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

test('USG-299 USG-321 the proof keeps what its body settled, in order, and nothing for a cost of 0', async () => {
  const { db } = scriptedDatabase();

  const noted = await db.transaction((tx) => {
    const proof = FinanceLock.open(tx, []);
    proof.noteMovement(makeMovement(100n));
    proof.noteMovement(makeMovement(0n));
    proof.noteMovement(makeMovement(-50n));
    return Promise.resolve(proof.listMovements());
  });

  expect(noted).toStrictEqual([makeMovement(100n), makeMovement(-50n)]);
});

test('USG-307 a body may open an operation until it has moved a total', async () => {
  const { db } = scriptedDatabase();

  const opening = db.transaction((tx) => {
    const proof = FinanceLock.open(tx, []);
    proof.noteMovement(makeMovement(0n));
    proof.assertNothingMoved();
    proof.noteMovement(makeMovement(1n));
    proof.assertNothingMoved();
    return Promise.resolve();
  });

  await expect(opening).rejects.toThrow(
    'opens an operation after it moved a total',
  );
});

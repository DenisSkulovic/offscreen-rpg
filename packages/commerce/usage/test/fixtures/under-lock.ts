import type { Db, Tx } from '@offscreen/db';
import { FinanceLock } from '../../src/transaction/finance-lock.state.js';
import { ACCOUNT as FREEZE_ACCOUNT } from './freeze-ledger.js';
import { ACCOUNT } from './scripted-ledger.js';

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** Runs `body` in one transaction with the proof that Usage's lock and the cases' payers are held. */
export async function underLock<T>(db: Db, body: Body<T>): Promise<T> {
  return await db.transaction((tx) =>
    body(tx, FinanceLock.open(tx, [ACCOUNT, FREEZE_ACCOUNT])),
  );
}

/** Runs `body` with the proof that Usage's lock is held, and the row of no payer. */
export async function underNobodysLock<T>(db: Db, body: Body<T>): Promise<T> {
  return await db.transaction((tx) => body(tx, FinanceLock.open(tx, [])));
}

/** Runs `body` with a proof whose `financeTransaction` has already ended. */
export async function afterLock<T>(db: Db, body: Body<T>): Promise<T> {
  return await db.transaction((tx) => {
    const ended = FinanceLock.open(tx, [ACCOUNT]);
    FinanceLock.close(ended);
    return body(tx, ended);
  });
}

import type { Db, Tx } from '@offscreen/db';
import type { ExpectedStatement } from '@offscreen/db/testing';
import type { Movement } from '../../src/allowance/meters/movement.rules.js';
import { FinanceLock } from '../../src/transaction/finance-lock.state.js';
import { ACCOUNT as FREEZE_ACCOUNT } from './freeze-ledger.js';
import { ACCOUNT } from './scripted-ledger.js';

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** A lock that a body takes itself, granted: the limit of its wait, the lock, and the caller's wait again. */
export const LOCK_IN_BODY: readonly ExpectedStatement[] = [
  {
    statement: "current_setting('lock_timeout')",
    answer: [{ previous: '0' }],
    optional: true,
  },
  { statement: 'pg_advisory_xact_lock', optional: true },
  { statement: /^SELECT set_config\('lock_timeout'/, optional: true },
];

/** Runs `body` in one transaction with the proof that Usage's lock and the cases' payers are held. */
export async function underLock<T>(db: Db, body: Body<T>): Promise<T> {
  return await db.transaction((tx) =>
    body(tx, FinanceLock.open(tx, [ACCOUNT, FREEZE_ACCOUNT])),
  );
}

/** `underLock`, and what the bodies under it noted for the totals. */
export function makeNotingLock() {
  const moved: Movement[] = [];
  const lock: typeof underLock = async (db, body) =>
    await underLock(db, async (tx, fin) => {
      const answer = await body(tx, fin);
      moved.push(...fin.listMovements());
      return answer;
    });
  return { lock, moves: () => moved.map(toNamedFacts) };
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

/** A movement without the other columns of the rows that it was noted from. */
function toNamedFacts({ op, route, settled }: Movement): Movement {
  const { id, mode, accountId, openedDay } = op;
  const { source, provider, item } = route;
  return {
    op: { id, mode, accountId, openedDay },
    route: { source, provider, item },
    settled,
  };
}

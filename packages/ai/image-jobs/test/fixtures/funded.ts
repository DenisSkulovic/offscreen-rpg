// A funded Usage operation for a test, built through Usage's own operations: an enabled account with
// its limits, an open scripted operation and its execution binding.
import { randomUUID } from 'node:crypto';
import type { Db, Tx } from '@offscreen/db';
import {
  createUsageServices,
  type FinanceLock,
  type NamedPayer,
} from '@offscreen/usage/composition';
import { createSeedingServices } from '@offscreen/usage/testing';
import type { TestDatabase } from '@offscreen/db/test-database';
import { rowsOf } from './rows.js';

const usage = createUsageServices();
const seeding = createSeedingServices();

async function run<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  payer: NamedPayer = 'nobody',
): Promise<T> {
  const result = await usage.finance.financeTransaction(db, payer, body);
  if (result.kind !== 'committed') {
    throw new Error(`usage call: ${JSON.stringify(result)}`);
  }
  return result.value;
}

async function limit(
  fx: TestDatabase,
  window: 'lifetime' | 'day',
  accountId: string | null,
  amount: bigint,
) {
  const rows = await rowsOf(
    fx,
    accountId === null
      ? `select version from usage_limit where mode = 'scripted' and account_id is null and "window" = $1`
      : `select version from usage_limit where mode = 'scripted' and account_id = $2 and "window" = $1`,
    accountId === null ? [window] : [window, accountId],
  );
  const version = rows[0]?.version;
  await run(fx.owner, (tx, fin) =>
    seeding.limits.setLimit(tx, fin, {
      changeId: randomUUID(),
      mode: 'scripted',
      accountId,
      window,
      amountMicrousd: amount,
      expectedVersion: typeof version === 'number' ? version : null,
      operatorId: 'test',
      reason: 'test',
    }),
  );
}

interface Allocation {
  readonly source: 'image';
  readonly provider: string;
  readonly item: string;
  readonly maxMicrousd: bigint;
}

/** An open scripted operation of a fresh account, bound to no execution yet. */
export async function openFunded(
  fx: TestDatabase,
  allocation: Allocation,
  maxAttempts: number,
): Promise<string> {
  const userId = `user-${randomUUID()}`;
  const account = await run(fx.db, (tx, fin) =>
    seeding.accounts.createAccount(tx, fin, userId),
  );
  if (account.kind !== 'account') {
    throw new Error(`account: ${JSON.stringify(account)}`);
  }
  const { accountId } = account;
  await limit(fx, 'lifetime', null, 1_000_000_000n);
  await limit(fx, 'day', null, 1_000_000_000n);
  await limit(fx, 'lifetime', accountId, 1_000_000_000n);
  const opened = await run(
    fx.db,
    (tx, fin) =>
      usage.operations.openOperation(tx, fin, {
        taskKey: `task/${randomUUID()}`,
        mode: 'scripted',
        accountId,
        allocations: [allocation],
        maxAttempts,
        deadline: new Date(Date.now() + 86_400_000).toISOString(),
        actorId: 'actor',
        purpose: 'image-jobs test',
        subjectId: null,
      }),
    { userId },
  );
  if (opened.kind !== 'opened') {
    throw new Error(`open: ${JSON.stringify(opened)}`);
  }
  return opened.operationId;
}

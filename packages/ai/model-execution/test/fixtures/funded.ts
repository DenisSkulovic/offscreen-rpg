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

export interface Funded {
  readonly operationId: string;
  readonly execution: string;
}

interface Allocation {
  readonly source: 'llm';
  readonly provider: string;
  readonly item: string;
  readonly maxMicrousd: bigint;
}

/** An open scripted operation of a fresh account, bound to no execution yet. */
export async function openFunded(
  fx: TestDatabase,
  allocation: Allocation,
  maxAttempts: number,
  allowance = 1_000_000_000n,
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
  await limit(fx, 'lifetime', accountId, allowance);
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
        purpose: 'model-execution test',
        subjectId: null,
      }),
    { userId },
  );
  if (opened.kind !== 'opened') {
    throw new Error(`open: ${JSON.stringify(opened)}`);
  }
  return opened.operationId;
}

/** An open scripted operation for model calls, bound to a fresh execution. */
export async function funded(
  fx: TestDatabase,
  options: {
    readonly cap?: bigint;
    readonly maxAttempts?: number;
    /** The account's lifetime limit, in micro-USD. */
    readonly allowance?: bigint;
  } = {},
): Promise<Funded> {
  const operationId = await openFunded(
    fx,
    {
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      maxMicrousd: options.cap ?? 1_000_000n,
    },
    options.maxAttempts ?? 5,
    options.allowance,
  );
  const execution = `exec-${randomUUID()}`;
  await run(
    fx.db,
    (tx, fin) =>
      usage.operations.bindExecution(tx, fin, { operationId, execution }),
    { operationId },
  );
  return { operationId, execution };
}

/** What opening one more small task for the operation's account answers. */
export async function openAgain(fx: TestDatabase, operationId: string) {
  const [row] = await rowsOf(
    fx,
    'select account_id from usage_operation where id = $1',
    [operationId],
  );
  return run(
    fx.db,
    (tx, fin) =>
      usage.operations.openOperation(tx, fin, {
        taskKey: `task/${randomUUID()}`,
        mode: 'scripted',
        accountId: String(row?.account_id),
        allocations: [
          {
            source: 'llm',
            provider: 'openrouter',
            item: 'model-a',
            maxMicrousd: 1n,
          },
        ],
        maxAttempts: 1,
        deadline: new Date(Date.now() + 86_400_000).toISOString(),
        actorId: 'actor',
        purpose: 'model-execution test',
        subjectId: null,
      }),
    { operationId },
  );
}

/** Freezes the platform's spending, inside no transaction of the code under test (USG-70). */
export async function setPlatformFrozen(
  fx: TestDatabase,
  frozen: boolean,
): Promise<void> {
  await rowsOf(
    fx,
    `insert into usage_freeze_change (change_id, account_id, version, frozen, operator_id, reason)
     select $1, null, coalesce(max(version), 0) + 1, $2, 'test', 'test'
       from usage_freeze_change where account_id is null`,
    [randomUUID(), frozen],
  );
}

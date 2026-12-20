// A funded Usage operation for a test, built through Usage's own operations: an enabled account with
// its limits, an open scripted operation and its execution binding.
import { randomUUID } from 'node:crypto';
import type { Db, Tx } from '@offscreen/db';
import {
  bindExecution,
  financeTransaction,
  openOperation,
  type FinanceLock,
} from '@offscreen/usage/composition';
import {
  createAccount,
  setAccountEnabled,
  setLimit,
} from '@offscreen/usage/testing';
import type { Fixture } from './postgres.js';

async function run<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(db, body);
  if (result.status !== 'committed') {
    throw new Error(`usage call: ${JSON.stringify(result)}`);
  }
  return result.value;
}

async function limit(
  fx: Fixture,
  window: 'lifetime' | 'day',
  accountId: string | null,
  amount: bigint,
) {
  const rows = await fx.sql(
    accountId === null
      ? `select version from usage_limit where mode = 'scripted' and account_id is null and "window" = $1`
      : `select version from usage_limit where mode = 'scripted' and account_id = $2 and "window" = $1`,
    accountId === null ? [window] : [window, accountId],
  );
  const version = rows[0]?.version;
  await run(fx.owner, (tx, fin) =>
    setLimit(tx, fin, {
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

/** An open scripted operation bound to a fresh execution. */
export async function funded(
  fx: Fixture,
  options: { readonly cap?: bigint; readonly maxAttempts?: number } = {},
): Promise<Funded> {
  const account = await run(fx.runtime, (tx, fin) =>
    createAccount(tx, fin, `user-${randomUUID()}`),
  );
  if (account.status !== 'account') {
    throw new Error(`account: ${JSON.stringify(account)}`);
  }
  const { accountId } = account;
  await run(fx.runtime, (tx, fin) =>
    setAccountEnabled(tx, fin, { accountId, enabled: true }),
  );
  await limit(fx, 'lifetime', null, 1_000_000_000n);
  await limit(fx, 'day', null, 1_000_000_000n);
  await limit(fx, 'lifetime', accountId, 1_000_000_000n);
  const opened = await run(fx.runtime, (tx, fin) =>
    openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode: 'scripted',
      accountId,
      allocations: [
        {
          source: 'llm',
          provider: 'openrouter',
          item: 'model-a',
          maxMicrousd: options.cap ?? 1_000_000n,
        },
      ],
      maxAttempts: options.maxAttempts ?? 5,
      deadline: new Date(Date.now() + 86_400_000).toISOString(),
      actorId: 'actor',
      purpose: 'model-execution test',
      storyId: null,
    }),
  );
  if (opened.status !== 'opened') {
    throw new Error(`open: ${JSON.stringify(opened)}`);
  }
  const { operationId } = opened;
  const execution = `exec-${randomUUID()}`;
  await run(fx.runtime, (tx, fin) =>
    bindExecution(tx, fin, { operationId, execution }),
  );
  return { operationId, execution };
}

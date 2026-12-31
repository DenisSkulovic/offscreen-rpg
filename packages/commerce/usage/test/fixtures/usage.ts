// Helpers for the specification tests: each runs one Usage call in its own transaction.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { Db, Tx } from '@offscreen/db';
import { createAccount, readAccountUsage, setLimit } from './administration.js';
import { must } from './must.js';
import {
  authorizeAttempt,
  bindExecution,
  financeTransaction,
  openOperation,
  reserveAttempt,
} from './funded.js';
import type { AccountUsage } from './administration.js';
import type { FinanceLock, Mode, OpenInput } from './funded.js';

export function show(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'bigint' ? `${String(v)}n` : v,
  );
}

/** The id of an opened (or already open) operation; fails the test for any refusal. */
export function operationIdOf(
  result: Awaited<ReturnType<typeof openOperation>>,
): string {
  assert.ok(
    result.kind === 'opened' || result.kind === 'existing',
    show(result),
  );
  return result.operationId;
}

/** The body's value; fails the test unless the transaction committed. */
export async function run<T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await financeTransaction(db, body);
  assert.equal(result.kind, 'committed', show(result));
  return (result as { value: T }).value;
}

export const DAY = 86_400_000;
export function tomorrow(): string {
  return new Date(Date.now() + DAY).toISOString();
}

export interface Funding {
  readonly mode?: Mode;
  readonly account?: bigint;
  readonly platformLifetime?: bigint;
  readonly platformDay?: bigint;
}

/** Sets the platform's `window` limit in `mode` to `amount`, whatever its version. */
export async function setPlatformLimit(
  { owner, admin }: { readonly owner: Db; readonly admin: Client },
  mode: Mode,
  window: 'lifetime' | 'day',
  amountMicrousd: bigint,
): Promise<void> {
  const { rows } = await admin.query<{ version: number }>(
    `
      SELECT
        version
      FROM
        usage_limit
      WHERE
        mode = $1
        AND account_id IS NULL
        AND "window" = $2
    `,
    [mode, window],
  );
  const result = await run(owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode,
      accountId: null,
      window,
      amountMicrousd,
      expectedVersion: rows[0]?.version ?? null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  assert.equal(result.kind, 'set', show(result));
}

/** A new user with an allowance in `mode`, and platform limits wide enough not to matter. */
export async function fundedAccount(
  { db, owner }: { readonly db: Db; readonly owner: Db },
  funding: Funding = {},
): Promise<{ userId: string; accountId: string }> {
  const mode = funding.mode ?? 'scripted';
  const userId = `user-${randomUUID()}`;
  const account = await run(db, (tx, fin) => createAccount(tx, fin, userId));
  assert.equal(account.kind, 'account');
  const { accountId } = account as { accountId: string };
  for (const [window, amount] of [
    ['lifetime', funding.platformLifetime ?? 1_000_000_000n],
    ['day', funding.platformDay ?? 1_000_000_000n],
  ] as const) {
    const set = await financeTransaction(owner, (tx, fin) =>
      setLimit(tx, fin, {
        changeId: randomUUID(),
        mode,
        accountId: null,
        window,
        amountMicrousd: amount,
        expectedVersion: null,
        operatorId: 'operator',
        reason: 'test',
      }),
    );
    assert.ok(set.kind === 'committed', show(set));
  }
  await run(owner, (tx, fin) =>
    setLimit(tx, fin, {
      changeId: randomUUID(),
      mode,
      accountId,
      window: 'lifetime',
      amountMicrousd: funding.account ?? 1_000_000n,
      expectedVersion: null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
  return { userId, accountId };
}

/** One allocation on the default route (`llm`, `openrouter`, `model-a`) for `cap`. */
export function defaultAllocations(cap: bigint): OpenInput['allocations'] {
  return [
    {
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      maxMicrousd: cap,
    },
  ];
}

export interface OpenOptions {
  readonly mode?: Mode;
  /** The cap of the one default allocation (`llm`, `openrouter`, `model-a`). */
  readonly cap?: bigint;
  /** Allocations instead of the one default; each source named here may be reserved. */
  readonly allocations?: {
    readonly source: string;
    readonly provider: string;
    readonly item: string;
    readonly maxMicrousd: bigint;
  }[];
  readonly maxAttempts?: number;
  readonly deadline?: string;
  readonly execution?: string;
}

/** An open operation bound to `execution` (default `exec-1`). */
export async function openBound(
  db: Db,
  accountId: string,
  options: OpenOptions = {},
): Promise<string> {
  const opened = await run(db, (tx, fin) =>
    openOperation(tx, fin, {
      taskKey: `task/${randomUUID()}`,
      mode: options.mode ?? 'scripted',
      accountId,
      allocations:
        options.allocations ?? defaultAllocations(options.cap ?? 1000n),
      maxAttempts: options.maxAttempts ?? 3,
      deadline: options.deadline ?? tomorrow(),
      actorId: 'actor',
      purpose: 'opening',
      subjectId: 'subject-1',
    }),
  );
  assert.equal(opened.kind, 'opened', show(opened));
  const { operationId } = opened as { operationId: string };
  const bound = await run(db, (tx, fin) =>
    bindExecution(tx, fin, {
      operationId,
      execution: options.execution ?? 'exec-1',
    }),
  );
  assert.equal(bound.kind, 'bound');
  return operationId;
}

/** A reserved attempt of `amount` under `key`. */
export async function reserved(
  db: Db,
  operationId: string,
  amountMicrousd: bigint,
  attemptKey = `call-${randomUUID()}`,
  source = 'llm',
): Promise<string> {
  const result = await run(db, (tx, fin) =>
    reserveAttempt(tx, fin, {
      operationId,
      execution: 'exec-1',
      attemptKey,
      source,
      provider: 'openrouter',
      item: 'model-a',
      amountMicrousd,
    }),
  );
  assert.equal(result.kind, 'reserved', show(result));
  return (result as { attemptId: string }).attemptId;
}

/** A reserved attempt, authorized. */
export async function authorized(
  db: Db,
  operationId: string,
  amountMicrousd: bigint,
  source = 'llm',
): Promise<string> {
  const attemptId = await reserved(
    db,
    operationId,
    amountMicrousd,
    undefined,
    source,
  );
  const result = await run(db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
  assert.equal(result.kind, 'authorized', show(result));
  return attemptId;
}

/** What the account read shows of an account that exists. */
export async function usageOf(
  { db, admin }: { readonly db: Db; readonly admin: Client },
  accountId: string,
  mode: Mode,
): Promise<Extract<AccountUsage, { kind: 'account' }>> {
  const { rows } = await admin.query<{ user_id: string }>(
    `
      SELECT
        user_id
      FROM
        usage_account
      WHERE
        id = $1
    `,
    [accountId],
  );
  const usage = await readAccountUsage(db, {
    userId: must(rows[0]).user_id,
    mode,
  });
  assert.ok(usage.kind === 'account', show(usage));
  return usage;
}

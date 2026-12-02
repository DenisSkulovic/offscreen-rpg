import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import type { Database, Transaction } from '@offscreen/db';
import { fail } from './errors.js';
import type { ActionContext, AuthorityAction, Deadline, TxContext } from './ports.js';
import type { F, Scope } from './tuples.js';

// Managed transactions (CONSTRUCTION §3). Only Database.transaction is used: no raw pool, no direct I/O, no nested
// transaction. Failure codes are the closed redacted set in errors.ts; an expired, non-positive or malformed
// deadline, a nested transaction and a lock-order inversion all map to 'refused-shape' (no dedicated code exists).

/** Mirrors @offscreen/db validate-policy MIN_BUDGET_MS (not exported from the package index). */
const MIN_BUDGET_MS = 1;
const MAX_OVERALL_MS = 5000;
const MAX_STATEMENT_MS = 2000;
const MAX_LOCK_MS = 1000;

export type ManagedBudget = { readonly timeoutMs: number; readonly statementTimeoutMs: number; readonly lockTimeoutMs: number };
type Tx = Database extends { transaction: (p: never, run: (tx: infer T) => Promise<unknown>) => unknown } ? T : Transaction;
export type SqlExec = { execute(query: unknown): Promise<{ readonly rows: readonly unknown[] }> };
type TransactionDb = Pick<Database, 'transaction'>;

/** Pure: floor positive remaining = min(monotonic, wall); refuse below 1ms; clamp 5000 / 2000 / 1000. */
export function computeBudget(deadline: Deadline, monotonicNowMs: number, wallNowMs: number): ManagedBudget {
  const { monotonicEndMs, wallEndEpochMs } = deadline;
  if (![monotonicEndMs, wallEndEpochMs, monotonicNowMs, wallNowMs].every(Number.isFinite) || monotonicEndMs <= 0 || wallEndEpochMs <= 0) {
    return fail('refused-shape');
  }
  const remaining = Math.floor(Math.min(monotonicEndMs - monotonicNowMs, wallEndEpochMs - wallNowMs));
  if (!(remaining >= MIN_BUDGET_MS)) return fail('refused-shape');
  const timeoutMs = Math.min(MAX_OVERALL_MS, remaining);
  const statementTimeoutMs = Math.min(MAX_STATEMENT_MS, timeoutMs);
  const lockTimeoutMs = Math.min(MAX_LOCK_MS, statementTimeoutMs);
  return { timeoutMs, statementTimeoutMs, lockTimeoutMs };
}

type Entry = {
  active: boolean;
  readonly deadline: Deadline;
  minted: { ctx: TxContext; binding: ActionContext } | null;
};
const entries = new WeakMap<object, Entry>();
const inTransaction = new AsyncLocalStorage<true>();

export type WriteSession = {
  readonly tx: Tx;
  readonly deadline: Deadline;
  /** Mints the single opaque context for this callback; a second mint is refused. */
  mint(binding: ActionContext['binding'], action: AuthorityAction, scope: Scope, subject: F | null): TxContext;
};

async function run<T>(
  db: TransactionDb,
  name: string,
  deadline: Deadline,
  readOnly: boolean,
  fn: (session: WriteSession) => Promise<T>,
): Promise<T> {
  if (inTransaction.getStore()) return fail('refused-shape');
  const budget = computeBudget(deadline, performance.now(), Date.now());
  return db.transaction(
    {
      name,
      workload: 'interactive',
      isolation: readOnly ? 'repeatable read' : 'read committed',
      readOnly,
      retry: 'none',
      ...budget,
    },
    (tx) =>
      inTransaction.run(true, async () => {
        const entry: Entry = { active: true, deadline, minted: null };
        entries.set(tx, entry);
        try {
          return await fn({
            tx,
            deadline,
            mint(binding, action, scope, subject) {
              if (readOnly || !entry.active || entry.minted) return fail('refused-shape');
              const ctx = Object.freeze({}) as unknown as TxContext;
              entry.minted = { ctx, binding: { binding, action, scope, subject } };
              return ctx;
            },
          });
        } finally {
          entry.active = false;
          entry.minted = null;
          entries.delete(tx);
        }
      }),
  );
}

export function withWrite<T>(db: TransactionDb, name: string, deadline: Deadline, fn: (session: WriteSession) => Promise<T>): Promise<T> {
  return run(db, name, deadline, false, fn);
}
export function withRead<T>(db: TransactionDb, name: string, deadline: Deadline, fn: (session: WriteSession) => Promise<T>): Promise<T> {
  return run(db, name, deadline, true, fn);
}

function sameScope(a: Scope, b: Scope): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Kernel-internal (not re-exported from index): assertContext semantics. */
export function isActiveContext(tx: Transaction, ctx: TxContext, action: AuthorityAction, scope: Scope): boolean {
  const entry = entries.get(tx);
  if (!entry || !entry.active || !entry.minted || entry.minted.ctx !== ctx) return false;
  if (entry.minted.binding.action !== action || !sameScope(entry.minted.binding.scope, scope)) return false;
  // Expired authorization is no authorization.
  return performance.now() < entry.deadline.monotonicEndMs && Date.now() < entry.deadline.wallEndEpochMs;
}

/** Kernel-internal: the immutable expectation carried by an active context, or null. */
export function activeContextBinding(tx: Transaction, ctx: TxContext): ActionContext | null {
  const entry = entries.get(tx);
  return entry?.active && entry.minted?.ctx === ctx ? entry.minted.binding : null;
}

export async function sqlNowMs(tx: Transaction): Promise<number> {
  // drizzle `sql` objects are declared twice (ESM/CJS) across @offscreen/db; execute through a narrow structural view.
  const result = await (tx as unknown as SqlExec).execute(sql`SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint AS now_ms`);
  const row = result.rows[0] as { now_ms?: unknown } | undefined;
  const raw = row?.now_ms;
  let value: number;
  if (typeof raw === 'string' && /^(0|[1-9][0-9]{0,15})$/.test(raw)) value = Number(raw);
  else if (typeof raw === 'bigint') value = Number(raw);
  else if (typeof raw === 'number') value = raw;
  else return fail('corrupt-retained');
  if (!Number.isSafeInteger(value) || value < 0 || (typeof raw === 'bigint' && BigInt(value) !== raw)) return fail('corrupt-retained');
  return value;
}

/**
 * Fence: call after locks and after every SQL wait/write. Fails with a typed refusal before the callback returns.
 * It authorizes the COMMIT attempt only; it does not guarantee acknowledgement before the instant, and the existing
 * managed pre-COMMIT budget still applies.
 */
export async function assertBeforeDeadline(tx: Transaction, retainedExpiryMs: number, monotonicEndMs: number): Promise<void> {
  if (!Number.isFinite(retainedExpiryMs) || !Number.isFinite(monotonicEndMs)) return fail('refused-shape');
  const now = await sqlNowMs(tx);
  if (now >= retainedExpiryMs || performance.now() >= monotonicEndMs) return fail('refused-shape');
}

import { randomUUID } from 'node:crypto';
import { and, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Tx } from '@offscreen/db';
import { clockTime } from './counting.js';
import {
  usageAccount,
  usageLimit,
  usageLimitChange,
} from './db/tables/index.js';
import { replayOf, type LimitChange } from './limit-replay.js';
import {
  retireLimitInput,
  setLimitInput,
  type RetireLimitInput,
  type SetLimitInput,
} from './inputs.js';
import {
  assertActive,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * Changing a limit: setting, retiring and reactivating, versioned, recorded and replayable by
 * change identity (USG-4, USG-61, USG-67). One limit row per identity; its state is the
 * version and `retiredAt`.
 */

/** The bound of USG-67 (REQUIREMENTS.md): active limits per mode for the platform and for each account. */
const MAX_ACTIVE_LIMITS = 32;
/** The mandatory limits of USG-10: the platform's lifetime and day, and the account's lifetime. */
export const MANDATORY_LIMITS = 3;

/** USG-10: a limit of scope everything that every opening needs; it cannot be retired. */
export function isMandatory(limit: {
  readonly accountId: string | null;
  readonly window: string;
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}): boolean {
  const everything =
    limit.source === null && limit.provider === null && limit.item === null;
  return (
    everything &&
    (limit.window === 'lifetime' ||
      (limit.accountId === null && limit.window === 'day'))
  );
}

const sameAs = (column: AnyPgColumn, value: string | number | null) =>
  value === null ? isNull(column) : eq(column, value);

type Limit = typeof usageLimit.$inferSelect;

/** The limit the change names, or undefined while it does not exist. */
async function limitOf(
  tx: Tx,
  { mode, accountId, scope, window, durationMinutes }: LimitChange,
) {
  const [current] = await tx
    .select()
    .from(usageLimit)
    .where(
      and(
        eq(usageLimit.mode, mode),
        sameAs(usageLimit.accountId, accountId),
        sameAs(usageLimit.source, scope.source),
        sameAs(usageLimit.provider, scope.provider),
        sameAs(usageLimit.item, scope.item),
        eq(usageLimit.window, window),
        sameAs(usageLimit.durationMinutes, durationMinutes),
      ),
    );
  return current;
}

async function accountExists(tx: Tx, accountId: string): Promise<boolean> {
  const [account] = await tx
    .select({ id: usageAccount.id })
    .from(usageAccount)
    .where(eq(usageAccount.id, accountId));
  return account !== undefined;
}

async function activeCount(
  tx: Tx,
  { mode, accountId }: LimitChange,
): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(usageLimit)
    .where(
      and(
        eq(usageLimit.mode, mode),
        sameAs(usageLimit.accountId, accountId),
        isNull(usageLimit.retiredAt),
      ),
    );
  return row?.n ?? 0;
}

/** The caller named a version other than the limit's current one, or retired an already retired limit. */
const isStale = (change: LimitChange, current: Limit | undefined): boolean =>
  (current?.version ?? null) !== change.expectedVersion ||
  (change.kind === 'retire' && current?.retiredAt !== null);

/** USG-67: whether this change would make one more limit active beyond the bound. */
async function exceedsBound(
  tx: Tx,
  change: LimitChange,
  current: Limit | undefined,
): Promise<boolean> {
  const activates = change.kind === 'set' && current?.retiredAt !== null;
  return activates && (await activeCount(tx, change)) >= MAX_ACTIVE_LIMITS;
}

/** A first version: only a set creates a limit (a retirement names the version of an existing one). */
async function insertLimit(
  tx: Tx,
  change: LimitChange,
  stamp: SQL,
): Promise<string> {
  const { mode, accountId, scope, window, durationMinutes } = change;
  if (change.amountMicrousd === null) {
    throw new Error('a retirement names an existing limit');
  }
  const id = randomUUID();
  await tx.insert(usageLimit).values({
    id,
    mode,
    accountId,
    ...scope,
    window,
    durationMinutes,
    amountMicrousd: change.amountMicrousd,
    version: 1,
    updatedAt: stamp,
  });
  return id;
}

/** Inserts the first version of a limit, or updates the existing one to its next version; returns its id. */
async function saveLimit(
  tx: Tx,
  change: LimitChange,
  current: Limit | undefined,
  stamp: SQL,
): Promise<string> {
  if (current === undefined) {
    return insertLimit(tx, change, stamp);
  }
  await tx
    .update(usageLimit)
    .set({
      amountMicrousd: change.amountMicrousd ?? current.amountMicrousd,
      version: current.version + 1,
      retiredAt: change.kind === 'retire' ? stamp : null,
      updatedAt: stamp,
    })
    .where(eq(usageLimit.id, current.id));
  return current.id;
}

/**
 * Writes the limit's next version and its change record at `at`; returns that version. Setting
 * a retired limit reactivates it: same identity, same windows.
 */
async function writeLimit(
  tx: Tx,
  change: LimitChange,
  current: Limit | undefined,
  at: string,
): Promise<number> {
  const stamp = sql`${at}::timestamptz`;
  const version = (current?.version ?? 0) + 1;
  await tx.insert(usageLimitChange).values({
    changeId: change.changeId,
    limitId: await saveLimit(tx, change, current, stamp),
    version,
    kind: change.kind,
    previousMicrousd: current?.amountMicrousd ?? null,
    amountMicrousd: change.amountMicrousd,
    operatorId: change.operatorId,
    reason: change.reason,
    changedAt: stamp,
  });
  return version;
}

async function changeLimit(
  tx: Tx,
  change: LimitChange,
): Promise<
  | {
      readonly status: 'set' | 'retired' | 'existing';
      readonly version: number;
    }
  | Refusal
  | Conflict
> {
  const replay = await replayOf(tx, change);
  if (replay !== undefined) {
    return replay;
  }
  if (change.kind === 'retire' && isMandatory({ ...change, ...change.scope })) {
    return denied('limit_mandatory');
  }
  if (
    change.accountId !== null &&
    !(await accountExists(tx, change.accountId))
  ) {
    return denied('account_missing');
  }
  const current = await limitOf(tx, change);
  if (isStale(change, current)) {
    return denied('version_mismatch');
  }
  if (await exceedsBound(tx, change, current)) {
    return denied('limit_bound');
  }
  const version = await writeLimit(tx, change, current, await clockTime(tx));
  return { status: change.kind === 'set' ? 'set' : 'retired', version };
}

/** USG-4: sets one limit against its expected version and records the change; reactivates a retired one (USG-61). */
export async function setLimit(tx: Tx, fin: FinanceLock, input: SetLimitInput) {
  assertActive(fin, tx);
  const parsed = setLimitInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  return changeLimit(tx, { ...parsed.data, kind: 'set' });
}

/** USG-61: retires one optional limit against its expected version and records the change. */
export async function retireLimit(
  tx: Tx,
  fin: FinanceLock,
  input: RetireLimitInput,
) {
  assertActive(fin, tx);
  const parsed = retireLimitInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  return changeLimit(tx, {
    ...parsed.data,
    kind: 'retire',
    amountMicrousd: null,
  });
}

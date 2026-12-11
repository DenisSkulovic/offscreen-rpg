import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAccount, usageLimit, usageLimitChange } from './db/tables.js';
import { setLimitInput, type SetLimitInput } from './inputs.js';
import {
  assertActive,
  conflict,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/* Changing a limit: versioned, recorded, replayable by change identity (USG-4). */

type LimitChange = ReturnType<typeof setLimitInput.parse>;

/** USG-4 replay: the earlier answer to this change identity, if it was used. */
async function replayOf(
  tx: Tx,
  change: LimitChange,
): Promise<
  | { readonly status: 'existing'; readonly version: number }
  | Conflict
  | undefined
> {
  const [earlier] = await tx
    .select({ change: usageLimitChange, limit: usageLimit })
    .from(usageLimitChange)
    .innerJoin(usageLimit, eq(usageLimit.id, usageLimitChange.limitId))
    .where(eq(usageLimitChange.changeId, change.changeId));
  if (earlier === undefined) {
    return undefined;
  }
  const same =
    earlier.limit.mode === change.mode &&
    earlier.limit.accountId === change.accountId &&
    earlier.limit.window === change.window &&
    earlier.change.amountMicrousd === change.amountMicrousd &&
    earlier.change.version === (change.expectedVersion ?? 0) + 1 &&
    earlier.change.operatorId === change.operatorId &&
    earlier.change.reason === change.reason;
  return same
    ? { status: 'existing', version: earlier.change.version }
    : conflict;
}

/** The limit the change names, or undefined while it does not exist. */
async function limitOf(tx: Tx, { mode, accountId, window }: LimitChange) {
  const [current] = await tx
    .select()
    .from(usageLimit)
    .where(
      and(
        eq(usageLimit.mode, mode),
        accountId === null
          ? isNull(usageLimit.accountId)
          : eq(usageLimit.accountId, accountId),
        eq(usageLimit.window, window),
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

/** Writes the limit's next version and its change record; returns that version. */
async function writeLimit(
  tx: Tx,
  change: LimitChange,
  current: Awaited<ReturnType<typeof limitOf>>,
): Promise<number> {
  const { mode, accountId, window, amountMicrousd } = change;
  const version = (current?.version ?? 0) + 1;
  const limitId = current?.id ?? randomUUID();
  if (current === undefined) {
    await tx.insert(usageLimit).values({
      id: limitId,
      mode,
      accountId,
      window,
      amountMicrousd,
      version,
    });
  } else {
    await tx
      .update(usageLimit)
      .set({ amountMicrousd, version, updatedAt: sql`now()` })
      .where(eq(usageLimit.id, limitId));
  }
  await tx.insert(usageLimitChange).values({
    changeId: change.changeId,
    limitId,
    version,
    previousMicrousd: current?.amountMicrousd ?? null,
    amountMicrousd,
    operatorId: change.operatorId,
    reason: change.reason,
  });
  return version;
}

/** USG-4: sets one limit against its expected version and records the change. */
export async function setLimit(
  tx: Tx,
  fin: FinanceLock,
  input: SetLimitInput,
): Promise<
  | { readonly status: 'set' | 'existing'; readonly version: number }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  const parsed = setLimitInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const change = parsed.data;
  const replay = await replayOf(tx, change);
  if (replay !== undefined) {
    return replay;
  }
  if (
    change.accountId !== null &&
    !(await accountExists(tx, change.accountId))
  ) {
    return denied('account_missing');
  }
  const current = await limitOf(tx, change);
  if ((current?.version ?? null) !== change.expectedVersion) {
    return denied('version_mismatch');
  }
  const version = await writeLimit(tx, change, current);
  return { status: 'set', version };
}

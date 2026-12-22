import { desc, eq, isNull, or } from 'drizzle-orm';
import type { Db, Executor, Tx } from '@offscreen/db';
import { usageAccount, usageFreezeChange } from './db/tables/index.js';
import { z } from 'zod';
import { limitRecord, uuid } from './inputs.js';
import {
  assertActive,
  conflict,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/* The operator's freeze of spending, of one account or of the platform (USG-69, USG-70). */

export const setFreezeInput = z.strictObject({
  changeId: uuid,
  /** None for the platform. */
  accountId: uuid.nullable(),
  frozen: z.boolean(),
  /** The current freeze version; none where nothing was recorded. */
  expectedVersion: z.number().int().positive().nullable(),
  ...limitRecord,
});
export type SetFreezeInput = z.input<typeof setFreezeInput>;

export interface FreezeState {
  readonly frozen: boolean;
  readonly version: number;
  readonly operatorId: string;
  readonly reason: string;
  readonly changedAt: string;
}

const subject = (accountId: string | null) =>
  accountId === null
    ? isNull(usageFreezeChange.accountId)
    : eq(usageFreezeChange.accountId, accountId);

/** The latest change of the account, or of the platform for null; null when nothing was recorded. */
export async function latestFreeze(
  db: Executor,
  accountId: string | null,
): Promise<FreezeState | null> {
  const [latest] = await db
    .select()
    .from(usageFreezeChange)
    .where(subject(accountId))
    .orderBy(desc(usageFreezeChange.version))
    .limit(1);
  if (latest === undefined) {
    return null;
  }
  const { frozen, version, operatorId, reason, changedAt } = latest;
  return { frozen, version, operatorId, reason, changedAt };
}

/** USG-70: whether the account or the platform is frozen. */
export async function isFrozen(
  db: Executor,
  accountId: string,
): Promise<boolean> {
  const latest = await db
    .selectDistinctOn([usageFreezeChange.accountId], {
      frozen: usageFreezeChange.frozen,
    })
    .from(usageFreezeChange)
    .where(or(subject(accountId), subject(null)))
    .orderBy(usageFreezeChange.accountId, desc(usageFreezeChange.version));
  return latest.some((change) => change.frozen);
}

/** USG-36: the platform's freeze alone. */
export function readPlatformFreeze(db: Db): Promise<FreezeState | null> {
  return latestFreeze(db, null);
}

/** The recorded answer of a change identity already used, or undefined. */
async function replayOf(
  tx: Tx,
  change: ReturnType<typeof setFreezeInput.parse>,
) {
  const [recorded] = await tx
    .select()
    .from(usageFreezeChange)
    .where(eq(usageFreezeChange.changeId, change.changeId));
  if (recorded === undefined) {
    return undefined;
  }
  const same =
    recorded.accountId === change.accountId &&
    recorded.frozen === change.frozen &&
    recorded.version === (change.expectedVersion ?? 0) + 1 &&
    recorded.operatorId === change.operatorId &&
    recorded.reason === change.reason;
  return same
    ? { status: 'existing' as const, version: recorded.version }
    : conflict;
}

async function accountMissing(tx: Tx, accountId: string | null) {
  if (accountId === null) {
    return false;
  }
  const [account] = await tx
    .select({ id: usageAccount.id })
    .from(usageAccount)
    .where(eq(usageAccount.id, accountId));
  return account === undefined;
}

/** USG-69: records one freeze or unfreeze against the current freeze version. */
export async function setFreeze(
  tx: Tx,
  fin: FinanceLock,
  input: SetFreezeInput,
): Promise<
  | { readonly status: 'set' | 'existing'; readonly version: number }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  const parsed = setFreezeInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const change = parsed.data;
  const replay = await replayOf(tx, change);
  if (replay !== undefined) {
    return replay;
  }
  if (await accountMissing(tx, change.accountId)) {
    return denied('account_missing');
  }
  const current = await latestFreeze(tx, change.accountId);
  if ((current?.version ?? null) !== change.expectedVersion) {
    return denied('version_mismatch');
  }
  const version = (current?.version ?? 0) + 1;
  await tx.insert(usageFreezeChange).values({
    changeId: change.changeId,
    accountId: change.accountId,
    version,
    frozen: change.frozen,
    operatorId: change.operatorId,
    reason: change.reason,
  });
  return { status: 'set', version };
}

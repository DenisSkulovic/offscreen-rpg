import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageLimit, usageLimitChange } from './db/tables/index.js';
import type { setLimitInput } from './inputs.js';
import { conflict, type Conflict } from './transaction.js';

/** A parsed change of either kind; a retirement has no amount. */
export type LimitChange = Omit<
  ReturnType<typeof setLimitInput.parse>,
  'amountMicrousd'
> & {
  readonly kind: 'set' | 'retire';
  readonly amountMicrousd: bigint | null;
};
/** USG-4 replay: the earlier answer to this change identity, if it was used. */
export async function replayOf(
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
  const identity = (l: {
    mode: string;
    accountId: string | null;
    source: string | null;
    provider: string | null;
    item: string | null;
    window: string;
    durationMinutes: number | null;
  }) =>
    JSON.stringify([
      l.mode,
      l.accountId,
      l.source,
      l.provider,
      l.item,
      l.window,
      l.durationMinutes,
    ]);
  const same =
    identity(earlier.limit) === identity({ ...change, ...change.scope }) &&
    earlier.change.kind === change.kind &&
    earlier.change.amountMicrousd === change.amountMicrousd &&
    earlier.change.version === (change.expectedVersion ?? 0) + 1 &&
    earlier.change.operatorId === change.operatorId &&
    earlier.change.reason === change.reason;
  return same
    ? { status: 'existing', version: earlier.change.version }
    : conflict;
}

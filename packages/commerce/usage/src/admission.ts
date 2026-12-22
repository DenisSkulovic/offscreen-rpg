import { randomUUID } from 'node:crypto';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  activeLimits,
  clockTime,
  countLimits,
  type CountedLimit,
} from './counting.js';
import { usageAllocation, usageOperation } from './db/tables/index.js';
import {
  headroomInput,
  openInput,
  type HeadroomInput,
  type Mode,
  type OpenInput,
} from './inputs.js';
import {
  moveMeters,
  PLATFORM_TIME_ZONE,
  positionOf,
  scopeKeyOf,
  scopesOf,
  type Scope,
} from './meters.js';
import { payerRefusal } from './operations.js';
import { recordWindows } from './windows.js';
import {
  assertActive,
  conflict,
  denied,
  type Conflict,
  type DenyReason,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * Admission (USG-9 to USG-13, USG-63, USG-64): holds every allocation against every
 * applicable limit at once, or refuses and writes nothing. The admission time is read once,
 * after the finance lock is held, by the public functions; the steps below take it as an
 * ordinary parameter and read no clock, so a test can place an admission anywhere in time.
 */

type Fields = ReturnType<typeof openInput.parse>;
type Allocations = Fields['allocations'];

/** The money each scope would hold if every allocation were admitted. */
function demandOf(
  allocations: Allocations,
): Map<string, { scope: Scope; amount: bigint }> {
  const demand = new Map<string, { scope: Scope; amount: bigint }>();
  for (const route of allocations) {
    for (const scope of scopesOf(route)) {
      const key = scopeKeyOf(scope);
      demand.set(key, {
        scope,
        amount: (demand.get(key)?.amount ?? 0n) + route.maxMicrousd,
      });
    }
  }
  return demand;
}

/** USG-10: the account's lifetime limit of scope everything; without it there is nothing to spend. */
const isAllowance = (limit: CountedLimit['limit']): boolean =>
  limit.accountId !== null &&
  limit.window === 'lifetime' &&
  limit.source === null &&
  limit.provider === null &&
  limit.item === null;

type Check =
  | { readonly refusal: DenyReason }
  | { readonly refusal?: undefined; readonly counted: CountedLimit[] };

/**
 * USG-10, USG-12: the refusal an operation with these allocations would get at `at`, or the
 * counted limits it is admitted under. The account's limits are checked before the platform's.
 */
async function check(
  db: Executor,
  open: { accountId: string; mode: Mode; allocations: Allocations },
  at: string,
): Promise<Check> {
  const { accountId, mode, allocations } = open;
  const active = await activeLimits(db, mode, accountId);
  if (!active.some(isAllowance)) {
    return { refusal: 'account_limit_exceeded' };
  }
  const demand = demandOf(allocations);
  const counted = await countLimits(
    db,
    { mode, accountId, at },
    active.filter((l) => demand.has(scopeKeyOf(l))),
  );
  const over = (account: boolean) =>
    counted.some(
      (c) =>
        (c.limit.accountId !== null) === account &&
        c.remainingMicrousd < (demand.get(scopeKeyOf(c.limit))?.amount ?? 0n),
    );
  if (over(true)) {
    return { refusal: 'account_limit_exceeded' };
  }
  return over(false) ? { refusal: 'platform_limit_exceeded' } : { counted };
}

/** USG-12: whether an operation with these allocations would be admitted at `at`. Writes nothing. */
export async function checkHeadroomAt(
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
  at: string,
): Promise<{ readonly status: 'ok' } | Refusal> {
  assertActive(fin, tx);
  const parsed = headroomInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const refusal =
    (await payerRefusal(tx, parsed.data.accountId)) ??
    (await check(tx, parsed.data, at)).refusal;
  return refusal === undefined ? { status: 'ok' } : denied(refusal);
}

export async function checkHeadroom(
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
): Promise<{ readonly status: 'ok' } | Refusal> {
  assertActive(fin, tx);
  return checkHeadroomAt(tx, fin, input, await clockTime(tx));
}

/** USG-11: whether a stored opening is the same request, its allocations compared as a set. */
async function sameOpening(
  tx: Tx,
  existing: typeof usageOperation.$inferSelect & {
    readonly sameDeadline: boolean;
  },
  open: Fields,
): Promise<boolean> {
  if (
    existing.mode !== open.mode ||
    existing.accountId !== open.accountId ||
    existing.capMicrousd !== open.capMicrousd ||
    existing.maxAttempts !== open.maxAttempts ||
    !existing.sameDeadline ||
    existing.actorId !== open.actorId ||
    existing.purpose !== open.purpose ||
    existing.storyId !== open.storyId
  ) {
    return false;
  }
  const stored = await tx
    .select()
    .from(usageAllocation)
    .where(eq(usageAllocation.operationId, existing.id));
  const key = (a: { source: string; provider: string; item: string }) =>
    JSON.stringify([a.source, a.provider, a.item]);
  const wanted = new Map(open.allocations.map((a) => [key(a), a.maxMicrousd]));
  return (
    stored.length === wanted.size &&
    stored.every((a) => wanted.get(key(a)) === a.capMicrousd)
  );
}

async function insertOperation(
  tx: Tx,
  open: Fields,
  when: { readonly deadline: string; readonly at: string },
) {
  const { deadline, at } = when;
  const [op] = await tx
    .insert(usageOperation)
    .values({
      id: randomUUID(),
      taskKey: open.taskKey,
      mode: open.mode,
      accountId: open.accountId,
      capMicrousd: open.capMicrousd,
      maxAttempts: open.maxAttempts,
      deadline,
      actorId: open.actorId,
      purpose: open.purpose,
      storyId: open.storyId,
      openedAt: sql`${at}::timestamptz`,
      openedDay: sql`(${at}::timestamptz at time zone ${PLATFORM_TIME_ZONE})::date`,
      attemptCount: 0,
    })
    .returning();
  if (op === undefined) {
    throw new Error('the operation insert returned no row');
  }
  await tx.insert(usageAllocation).values(
    open.allocations.map((a) => ({
      operationId: op.id,
      source: a.source,
      provider: a.provider,
      item: a.item,
      capMicrousd: a.maxMicrousd,
      settledMicrousd: 0n,
      reservedMicrousd: 0n,
    })),
  );
  return op;
}

/** USG-9: holds each allocation in every scope it belongs to. */
async function holdAllocations(
  tx: Tx,
  op: typeof usageOperation.$inferSelect,
  allocations: Allocations,
): Promise<void> {
  for (const a of allocations) {
    await moveMeters(tx, {
      op,
      route: a,
      before: undefined,
      after: positionOf(
        { closed: false, outcome: null },
        {
          capMicrousd: a.maxMicrousd,
          settledMicrousd: 0n,
          reservedMicrousd: 0n,
        },
      ),
    });
  }
}

/** USG-9 to USG-13: holds every allocation against every applicable limit at `at`, or refuses. */
export async function openOperationAt(
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
  at: string,
): Promise<
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  const parsed = openInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const open = parsed.data;
  const deadline = new Date(open.deadline).toISOString();
  const [existing] = await tx
    .select({
      ...getTableColumns(usageOperation),
      sameDeadline: sql<boolean>`${usageOperation.deadline} = ${deadline}::timestamptz`,
    })
    .from(usageOperation)
    .where(eq(usageOperation.taskKey, open.taskKey));
  if (existing !== undefined) {
    return (await sameOpening(tx, existing, open))
      ? { status: 'existing', operationId: existing.id }
      : conflict;
  }
  const refusal = await payerRefusal(tx, open.accountId);
  if (refusal !== undefined) {
    return denied(refusal);
  }
  const admitted = await check(tx, open, at);
  if (admitted.refusal !== undefined) {
    return denied(admitted.refusal);
  }
  const op = await insertOperation(tx, open, { deadline, at });
  await recordWindows(tx, op.id, at, admitted.counted);
  await holdAllocations(tx, op, open.allocations);
  return { status: 'opened', operationId: op.id };
}

/** USG-63: the admission time is read once, after the lock is held. */
export async function openOperation(
  tx: Tx,
  fin: FinanceLock,
  input: OpenInput,
): Promise<
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict
> {
  assertActive(fin, tx);
  return openOperationAt(tx, fin, input, await clockTime(tx));
}

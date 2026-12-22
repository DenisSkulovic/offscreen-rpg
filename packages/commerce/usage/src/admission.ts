import { randomUUID } from 'node:crypto';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  activeLimits,
  clockTime,
  countLimits,
  type CountedLimit,
} from './counting.js';
import { usageAllocation, usageOperation } from './db/tables/index.js';
import {
  admissionRefusal,
  applicableLimits,
  replayedOpening,
  windowsToJoin,
  type Opening,
} from './decisions/admission.js';
import {
  headroomInput,
  openInput,
  type HeadroomInput,
  type OpenInput,
} from './inputs.js';
import { moveMeters, PLATFORM_TIME_ZONE, positionOf } from './meters.js';
import { readPayerRefusal } from './operations.js';
import { recordWindows } from './windows.js';
import {
  assertActive,
  denied,
  type Conflict,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/*
 * Admission (USG-9 to USG-13, USG-63, USG-64): holds every allocation against every
 * applicable limit at once, or refuses and writes nothing. The admission time is read once,
 * after the finance lock is held, by the public functions; the steps below take it as an
 * ordinary parameter and read no clock, so a test can place an admission anywhere in time.
 */

/** USG-10, USG-12: the counted limits the allocations are admitted under at `at`, or the refusal. */
async function admit(
  tx: Tx,
  open: Pick<Opening, 'accountId' | 'mode' | 'allocations'>,
  at: string,
): Promise<{ counted: CountedLimit[] } | Refusal> {
  const { accountId, mode, allocations } = open;
  const payer = await readPayerRefusal(tx, accountId);
  const active = await activeLimits(tx, mode, accountId);
  const counted = await countLimits(
    tx,
    { mode, accountId, at },
    applicableLimits(active, allocations),
  );
  const refusal = admissionRefusal({
    payer,
    activeLimits: active,
    counted,
    allocations,
  });
  return refusal === undefined ? { counted } : denied(refusal);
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
  const admitted = await admit(tx, parsed.data, at);
  return 'status' in admitted ? admitted : { status: 'ok' };
}

export async function checkHeadroom(
  tx: Tx,
  fin: FinanceLock,
  input: HeadroomInput,
): Promise<{ readonly status: 'ok' } | Refusal> {
  assertActive(fin, tx);
  return checkHeadroomAt(tx, fin, input, await clockTime(tx));
}

/** USG-11: the answer the task key already has, if it was used. */
async function replayOpening(tx: Tx, open: Opening, deadline: string) {
  const [held] = await tx
    .select({
      ...getTableColumns(usageOperation),
      sameDeadline: sql<boolean>`${usageOperation.deadline} = ${deadline}::timestamptz`,
    })
    .from(usageOperation)
    .where(eq(usageOperation.taskKey, open.taskKey));
  const allocations = held
    ? await tx
        .select()
        .from(usageAllocation)
        .where(eq(usageAllocation.operationId, held.id))
    : [];
  return replayedOpening(
    held && { ...held, operationId: held.id, allocations },
    open,
  );
}

async function insertOperation(
  tx: Tx,
  open: Opening,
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
  allocations: Opening['allocations'],
): Promise<void> {
  for (const a of allocations) {
    await moveMeters(tx, {
      op,
      route: a,
      before: undefined,
      after: positionOf(
        { closed: false },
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
  const replay = await replayOpening(tx, open, deadline);
  if (replay !== undefined) {
    return replay;
  }
  const admitted = await admit(tx, open, at);
  if ('status' in admitted) {
    return admitted;
  }
  const op = await insertOperation(tx, open, { deadline, at });
  await recordWindows(tx, op.id, windowsToJoin(admitted.counted, at));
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

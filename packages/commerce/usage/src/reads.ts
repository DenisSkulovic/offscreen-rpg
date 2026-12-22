import { and, eq, ne, sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  usageAllocation,
  usageAttempt,
  usageFlag,
  usageOperation,
  usageSettlement,
} from './db/tables/index.js';
import type { Mode } from './inputs.js';
import { positionOf, type AllocationMoney, type Route } from './meters.js';
import { canonicalDecimal, parseDecimal } from './money.js';

/* Read-only views (USG-35, USG-36). They take no lock and write nothing. */

export interface AttemptView {
  readonly attemptId: string;
  readonly attemptKey: string;
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  /** The upstream execution host, when it was known before dispatch. */
  readonly host: string | null;
  readonly state: 'reserved' | 'authorized' | 'settled' | 'released';
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  /** The provider's exact USD cost, once settled. */
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  readonly measurements: Readonly<Record<string, number>> | null;
  /** Who booked the cost: `runtime`, or the operator who resolved it. */
  readonly settledBy: string | null;
  /** Flags still open. */
  readonly flags: readonly string[];
}

export interface AllocationView {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
  readonly capMicrousd: bigint;
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
}

export interface OperationView {
  readonly operationId: string;
  readonly taskKey: string;
  readonly mode: Mode;
  readonly accountId: string;
  readonly actorId: string;
  readonly purpose: string;
  readonly storyId: string | null;
  readonly execution: string | null;
  readonly capMicrousd: bigint;
  readonly maxAttempts: number;
  readonly deadline: string;
  readonly openedAt: string;
  readonly closedAt: string | null;
  readonly outcome: 'delivered' | 'failed' | null;
  /** The exact sum of the settled costs, plain decimal USD. */
  readonly settledUsd: string;
  /** Sums over the operation's allocations. */
  readonly settledMicrousd: bigint;
  readonly reservedMicrousd: bigint;
  readonly unreservedMicrousd: bigint;
  readonly heldMicrousd: bigint;
  /** The routes the cap was split into, in route order. */
  readonly allocations: readonly AllocationView[];
  /** In attempt creation order. */
  readonly attempts: readonly AttemptView[];
}

/** An operation's attempts in creation order, with their unresolved flags and who settled each. */
async function attemptsOf(
  db: Executor,
  operationId: string,
): Promise<AttemptView[]> {
  const attempts = await db
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, operationId))
    .orderBy(usageAttempt.createdAt, usageAttempt.id);
  const flags = await db
    .select({ attemptId: usageFlag.attemptId, kind: usageFlag.kind })
    .from(usageFlag)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageFlag.attemptId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    );
  const settlements = await db
    .selectDistinctOn([usageSettlement.attemptId], {
      attemptId: usageSettlement.attemptId,
      reporter: usageSettlement.reporter,
    })
    .from(usageSettlement)
    .innerJoin(usageAttempt, eq(usageAttempt.id, usageSettlement.attemptId))
    .where(
      and(
        eq(usageAttempt.operationId, operationId),
        eq(usageAttempt.state, 'settled'),
        ne(usageSettlement.kind, 'unknown'),
      ),
    )
    .orderBy(
      usageSettlement.attemptId,
      usageSettlement.recordedAt,
      usageSettlement.id,
    );
  return attempts.map((a) => ({
    attemptId: a.id,
    attemptKey: a.attemptKey,
    source: a.source,
    provider: a.provider,
    item: a.item,
    host: a.host,
    state: a.state,
    amountMicrousd: a.amountMicrousd,
    effectId: a.effectId,
    costUsd: a.costUsd,
    costMicrousd: a.costMicrousd,
    measurements: a.measurements ?? null,
    settledBy: settlements.find((x) => x.attemptId === a.id)?.reporter ?? null,
    flags: flags.filter((f) => f.attemptId === a.id).map((f) => f.kind),
  }));
}

type AllocationTotals = Pick<
  OperationView,
  'settledMicrousd' | 'reservedMicrousd' | 'unreservedMicrousd' | 'heldMicrousd'
>;

/** USG-35: what an operation's allocations add up to. Overspending one gives none back. */
export function totalsOf(
  closed: boolean,
  allocations: readonly AllocationMoney[],
): AllocationTotals {
  const sum = (amount: (a: AllocationMoney) => bigint) =>
    allocations.reduce((total, a) => total + amount(a), 0n);
  const heldMicrousd = sum((a) => positionOf({ closed }, a).held);
  const reservedMicrousd = sum((a) => a.reservedMicrousd);
  return {
    settledMicrousd: sum((a) => a.settledMicrousd),
    reservedMicrousd,
    unreservedMicrousd: heldMicrousd - reservedMicrousd,
    heldMicrousd,
  };
}

/** In route order. */
export const inRouteOrder = <R extends Route>(routes: readonly R[]): R[] => {
  const name = (r: Route) => JSON.stringify([r.source, r.provider, r.item]);
  return [...routes].sort((x, y) => name(x).localeCompare(name(y)));
};

/** The operation's allocations in route order. */
async function allocationsOf(db: Executor, operationId: string) {
  const allocations = await db
    .select()
    .from(usageAllocation)
    .where(eq(usageAllocation.operationId, operationId));
  return inRouteOrder(allocations);
}

/** USG-35: one operation by id or task key, with its attempts and totals. */
export async function readOperation(
  db: Executor,
  by: { readonly operationId: string } | { readonly taskKey: string },
): Promise<OperationView | undefined> {
  const [op] = await db
    .select()
    .from(usageOperation)
    .where(
      'operationId' in by
        ? eq(usageOperation.id, by.operationId)
        : eq(usageOperation.taskKey, by.taskKey),
    );
  if (op === undefined) {
    return undefined;
  }
  const attempts = await attemptsOf(db, op.id);
  // A sum always returns one row; over no attempts it is zero.
  const [usd] = await db
    .select({
      total: sql<string>`coalesce(sum(${usageAttempt.costUsd}), 0)::text`,
    })
    .from(usageAttempt)
    .where(eq(usageAttempt.operationId, op.id));
  const allocations = await allocationsOf(db, op.id);
  return {
    operationId: op.id,
    taskKey: op.taskKey,
    mode: op.mode,
    accountId: op.accountId,
    actorId: op.actorId,
    purpose: op.purpose,
    storyId: op.storyId,
    execution: op.execution,
    capMicrousd: op.capMicrousd,
    maxAttempts: op.maxAttempts,
    deadline: op.deadline,
    openedAt: op.openedAt,
    closedAt: op.closedAt,
    outcome: op.outcome,
    settledUsd: canonicalDecimal(parseDecimal(usd?.total ?? '0')),
    ...totalsOf(op.closedAt !== null, allocations),
    allocations,
    attempts,
  };
}

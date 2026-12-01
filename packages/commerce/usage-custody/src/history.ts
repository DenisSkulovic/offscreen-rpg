import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import {
  storytellerAttempt,
  storytellerUsageAllocation,
} from '@offscreen/story-persistence/storyteller';
import type {
  BudgetScopeKeyV1,
  BudgetScopeV1,
  BudgetScopeSnapshotV1,
  BudgetSelectorV1,
  UsageBudgetPolicyV1,
  UsageClassificationV1,
  UsageMetricNameV1,
} from '@offscreen/usage-policy/budget-policy';
import {
  containsDispatch,
  normalizeFixedAnchorUtc,
  periodAt,
} from '@offscreen/usage-policy/budget-policy';
import type {
  CustodyCode,
  Result,
} from './contracts.js';
import { sha256CanonicalJson } from './encoding.js';
import type { VerifyLegacyFact } from './legacy-cutover.js';
import {
  CANDIDATE_FETCH_LIMIT,
  legacyScopePredicate,
  MAX_HISTORY_CANDIDATES,
  projectLegacyUsageLocked,
  safeInstantMs,
  selectorMatches,
  type HistoricalContribution,
  type LegacyProjectionInput,
} from './legacy-history.js';
import {
  classificationFromOperationPlan,
  validateNewSettledFactLocked,
} from './new-history.js';
import {
  inferenceAttempt,
  inferenceOperation,
} from './schema/operations.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from './schema/allocations.js';
import type {
  ScopePublicationHistoryRequest,
  ScopePublicationHistoryVerifier,
} from './scope-policies.js';

export type LegacyHistoricalFactVerifier = VerifyLegacyFact;

/** Synchronous fail-closed callback for null-verifier convenience paths. */
const UNPROVED_LEGACY_FACT: VerifyLegacyFact = () => ({ kind: 'unproved' });

const UNRESOLVED_ATTEMPT_STATES = new Set([
  'reserved',
  'dispatched',
  'uncertain',
]);

const OPEN_OPERATION_STATES = new Set(['open', 'held', 'uncertain']);

function refused(code: CustodyCode): Result<void> {
  return { kind: 'refused', code };
}

function ok(): Result<void> {
  return { kind: 'ok', value: undefined };
}

function selectorKey(selector: UsageBudgetPolicyV1['selector']): string {
  if (selector === undefined) {
    return '';
  }
  return sha256CanonicalJson(selector);
}

function periodKey(window: UsageBudgetPolicyV1['window']): string {
  if (window.kind === 'fixed') {
    return `fixed:${normalizeFixedAnchorUtc(window.anchorUtc)}:${window.durationSeconds}`;
  }
  return `rolling:${window.durationSeconds}`;
}

export function definitionStableBudgetKey(
  definition: UsageBudgetPolicyV1,
): string {
  return [
    definition.id,
    definition.metric,
    selectorKey(definition.selector),
    periodKey(definition.window),
  ].join('\u0000');
}

function definitionAppliesToScope(
  definition: UsageBudgetPolicyV1,
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
): boolean {
  if (definition.scope !== scope) {
    return false;
  }
  if (scope === 'platform') {
    return scopeKey === 'platform';
  }
  return true;
}

function checkedAdd(
  left: bigint,
  right: bigint,
): { kind: 'ok'; value: bigint } | { kind: 'overflow' } {
  const sum = left + right;
  if (sum < left || sum < right) {
    return { kind: 'overflow' };
  }
  return { kind: 'ok', value: sum };
}

function unresolvedReservationQuantity(
  metric: UsageMetricNameV1,
  attempt: typeof inferenceAttempt.$inferSelect,
): bigint | null {
  switch (metric) {
    case 'requests':
      return 1n;
    case 'input_tokens':
      return attempt.reservationInputTokens;
    case 'generated_tokens':
      return attempt.reservationGeneratedTokens;
    case 'microusd':
      return attempt.reservationMicrousd;
    case 'background_jobs':
      return attempt.reservationBackgroundJobs;
    default:
      return null;
  }
}

/**
 * Exact DB clock: one `SELECT clock_timestamp() AS now` row parsed to a safe epoch.
 * No wall-clock fallback; malformed or missing rows return null.
 */
export async function readDatabaseClockMs(tx: Transaction): Promise<number | null> {
  const result = await tx.execute(sql`SELECT clock_timestamp() AS now`);
  const rows = (result as { rows?: unknown }).rows;
  if (!Array.isArray(rows) || rows.length !== 1) {
    return null;
  }
  const row = rows[0];
  if (typeof row !== 'object' || row === null || !('now' in row)) {
    return null;
  }
  const raw = (row as { now: unknown }).now;
  const instant =
    raw instanceof Date
      ? raw
      : typeof raw === 'string' || typeof raw === 'number'
        ? new Date(raw)
        : null;
  if (instant === null) {
    return null;
  }
  const ms = instant.getTime();
  return Number.isSafeInteger(ms) && ms >= 0 ? ms : null;
}

export type NewUnresolvedExposure = Readonly<{
  attemptId: string;
  operationId: string;
  quantity: bigint;
}>;

export type NewUsageProjection = Readonly<{
  /** Verified, selector-matching settled facts (immutable; inPeriod computed by the definition window). */
  settled: readonly HistoricalContribution[];
  /** Selector-matching unresolved reservations, independent of date. */
  unresolved: readonly NewUnresolvedExposure[];
}>;

/**
 * Shared projection of generic (new-inference) attempts for one definition. Every
 * settled attempt is verified by validateNewSettledFactLocked before the selector or
 * period is applied; any failure refuses the whole projection (no partial totals).
 * Requires the caller's financial lock/session.
 */
export async function projectNewUsageLocked(
  tx: Transaction,
  input: LegacyProjectionInput,
): Promise<Result<NewUsageProjection>> {
  const { scope, scopeKey, definition, dbNowMs } = input;
  if (!Number.isSafeInteger(dbNowMs) || dbNowMs < 0) {
    return { kind: 'refused', code: 'invalid-history' };
  }
  let period: ReturnType<typeof periodAt>;
  try {
    period = periodAt(definition.window, dbNowMs);
  } catch {
    return { kind: 'refused', code: 'invalid-history' };
  }
  const rows = await tx
    .select({ attempt: inferenceAttempt, operation: inferenceOperation })
    .from(inferenceAttempt)
    .innerJoin(
      inferenceOperation,
      eq(inferenceAttempt.operationId, inferenceOperation.id),
    )
    .where(newOperationScopePredicate(scope, scopeKey))
    .limit(CANDIDATE_FETCH_LIMIT);
  if (rows.length > MAX_HISTORY_CANDIDATES) {
    return { kind: 'refused', code: 'invalid-history' };
  }
  const seen = new Set<string>();
  const settled: HistoricalContribution[] = [];
  const unresolved: NewUnresolvedExposure[] = [];

  for (const { attempt, operation } of rows) {
    if (seen.has(attempt.id)) {
      return { kind: 'refused', code: 'conflict' };
    }
    seen.add(attempt.id);
    if (scope === 'story' && operation.storyId === null) {
      return { kind: 'refused', code: 'invalid-history' };
    }
    if (UNRESOLVED_ATTEMPT_STATES.has(attempt.state)) {
      const classification = classificationFromOperationPlan(operation);
      if (classification === null) {
        return { kind: 'refused', code: 'invalid-history' };
      }
      if (!selectorMatches(definition.selector, classification)) {
        continue;
      }
      const quantity = unresolvedReservationQuantity(definition.metric, attempt);
      if (quantity === null || quantity < 0n) {
        return { kind: 'refused', code: 'invalid-history' };
      }
      unresolved.push(
        Object.freeze({
          attemptId: attempt.id,
          operationId: operation.id,
          quantity,
        }),
      );
      continue;
    }
    if (attempt.state === 'unsent') {
      if (
        attempt.outcome !== 'refused-unsent' ||
        attempt.dispatchAt !== null ||
        attempt.dispatchHash !== null ||
        attempt.dispatchReceipt !== null
      ) {
        return { kind: 'refused', code: 'invalid-history' };
      }
      continue;
    }
    if (attempt.state !== 'settled') {
      return { kind: 'refused', code: 'invalid-history' };
    }
    const fact = await validateNewSettledFactLocked(
      tx,
      attempt,
      operation,
      dbNowMs,
    );
    if (fact.kind !== 'ok') {
      return fact;
    }
    if (!selectorMatches(definition.selector, fact.value.classification)) {
      continue;
    }
    settled.push(
      Object.freeze({
        attemptId: attempt.id,
        quantity: fact.value.actual[definition.metric],
        dispatchAtMs: fact.value.dispatchAtMs,
        inPeriod: containsDispatch(
          definition.window,
          period,
          fact.value.dispatchAtMs,
          dbNowMs,
        ),
      }),
    );
  }
  return {
    kind: 'ok',
    value: Object.freeze({
      settled: Object.freeze(settled),
      unresolved: Object.freeze(unresolved),
    }),
  };
}

function newOperationScopePredicate(
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
) {
  if (scope === 'platform') {
    return sql`true`;
  }
  if (scope === 'account') {
    return eq(inferenceOperation.accountId, scopeKey);
  }
  return or(
    eq(inferenceOperation.storyId, scopeKey),
    isNull(inferenceOperation.storyId),
  );
}

function windowScopePredicate(scope: BudgetScopeV1, scopeKey: BudgetScopeKeyV1) {
  if (scope === 'platform') {
    return and(
      eq(inferenceOperationWindow.scope, 'platform'),
      eq(inferenceOperationWindow.scopeKey, 'platform'),
    );
  }
  if (scope === 'account') {
    return and(
      eq(inferenceOperationWindow.scope, 'account'),
      eq(inferenceOperationWindow.scopeKey, scopeKey),
    );
  }
  return and(
    eq(inferenceOperationWindow.scope, 'story'),
    eq(inferenceOperationWindow.scopeKey, scopeKey),
  );
}

type ProjectedContribution = Readonly<{
  attemptId: string;
  stableBudgetKey: string;
  metric: UsageMetricNameV1;
  quantity: bigint;
  unresolved: boolean;
  inPeriod: boolean;
}>;

function projectionAccumulator() {
  const settled = new Map<string, bigint>();
  const unresolved = new Map<string, bigint>();
  const seenAttemptBudget = new Set<string>();

  return {
    add(contribution: ProjectedContribution): Result<void> {
      const attemptBudgetKey = `${contribution.attemptId}\u0000${contribution.stableBudgetKey}`;
      if (seenAttemptBudget.has(attemptBudgetKey)) {
        return refused('conflict');
      }
      seenAttemptBudget.add(attemptBudgetKey);

      if (contribution.unresolved) {
        const prior = unresolved.get(contribution.stableBudgetKey) ?? 0n;
        const next = checkedAdd(prior, contribution.quantity);
        if (next.kind === 'overflow') {
          return refused('invalid-history');
        }
        unresolved.set(contribution.stableBudgetKey, next.value);
        return ok();
      }
      if (!contribution.inPeriod) {
        return ok();
      }
      const prior = settled.get(contribution.stableBudgetKey) ?? 0n;
      const next = checkedAdd(prior, contribution.quantity);
      if (next.kind === 'overflow') {
        return refused('invalid-history');
      }
      settled.set(contribution.stableBudgetKey, next.value);
      return ok();
    },
    settled,
    unresolved,
  };
}

async function verifyRetirementQuiescence(
  tx: Transaction,
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
  snapshot: BudgetScopeSnapshotV1,
  nowMs: number,
): Promise<Result<void>> {
  if (snapshot.retired.length === 0) {
    return ok();
  }

  const openOps = await tx
    .select({ id: inferenceOperation.id })
    .from(inferenceOperation)
  .where(
      and(
        newOperationScopePredicate(scope, scopeKey),
        inArray(
          inferenceOperation.state,
          Array.from(OPEN_OPERATION_STATES) as Array<
            'open' | 'held' | 'uncertain'
          >,
        ),
      ),
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (openOps.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }
  if (openOps.length > 0) {
    return refused('unresolved-liability');
  }

  for (const retirement of snapshot.retired) {
    const definition = retirement.definition;
    if (!definitionAppliesToScope(definition, scope, scopeKey)) {
      continue;
    }
    const period = periodAt(definition.window, nowMs);

    const legacyRows = await tx
      .select({
        id: storytellerAttempt.id,
        state: storytellerAttempt.state,
        dispatchedAt: storytellerAttempt.dispatchedAt,
        chargedMicrousd: storytellerAttempt.chargedMicrousd,
      })
      .from(storytellerAttempt)
      .where(
        and(
          legacyScopePredicate(scope, scopeKey),
          inArray(storytellerAttempt.state, [
            'reserved',
            'dispatched',
            'uncertain',
            'settled',
          ]),
        ),
      )
      .limit(CANDIDATE_FETCH_LIMIT);
    if (legacyRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const row of legacyRows) {
      if (UNRESOLVED_ATTEMPT_STATES.has(row.state)) {
        return refused('unresolved-liability');
      }
      const dispatchAtMs = safeInstantMs(row.dispatchedAt);
      if (dispatchAtMs === null) {
        return refused('invalid-history');
      }
      if (
        containsDispatch(definition.window, period, dispatchAtMs, nowMs)
      ) {
        return refused('unresolved-liability');
      }
    }

    const newRows = await tx
      .select({
        state: inferenceAttempt.state,
        dispatchAt: inferenceAttempt.dispatchAt,
      })
      .from(inferenceAttempt)
      .innerJoin(
        inferenceOperation,
        eq(inferenceAttempt.operationId, inferenceOperation.id),
      )
      .where(
        and(
          newOperationScopePredicate(scope, scopeKey),
          inArray(inferenceAttempt.state, [
            'reserved',
            'dispatched',
            'uncertain',
            'settled',
          ]),
        ),
      )
      .limit(CANDIDATE_FETCH_LIMIT);
    if (newRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const row of newRows) {
      if (UNRESOLVED_ATTEMPT_STATES.has(row.state)) {
        return refused('unresolved-liability');
      }
      if (row.state !== 'settled') {
        continue;
      }
      const dispatchAtMs = safeInstantMs(row.dispatchAt);
      if (dispatchAtMs === null) {
        return refused('invalid-history');
      }
      if (
        containsDispatch(definition.window, period, dispatchAtMs, nowMs)
      ) {
        return refused('unresolved-liability');
      }
    }
  }

  return ok();
}

async function verifyBoundedHistory(
  tx: Transaction,
  request: ScopePublicationHistoryRequest,
  verifyLegacyFact: LegacyHistoricalFactVerifier | null,
): Promise<Result<void>> {
  const nowMs = await readDatabaseClockMs(tx);
  if (nowMs === null) {
    return refused('invalid-history');
  }

  const definitions = request.nextSnapshot.definitions.filter((definition) =>
    definitionAppliesToScope(definition, request.scope, request.scopeKey),
  );

  const retirementCheck = await verifyRetirementQuiescence(
    tx,
    request.scope,
    request.scopeKey,
    request.nextSnapshot,
    nowMs,
  );
  if (retirementCheck.kind !== 'ok') {
    return retirementCheck;
  }

  const projector = projectionAccumulator();

  for (const definition of definitions) {
    const stableBudgetKey = definitionStableBudgetKey(definition);

    const legacy = await projectLegacyUsageLocked(
      tx,
      {
        scope: request.scope,
        scopeKey: request.scopeKey,
        definition,
        dbNowMs: nowMs,
      },
      verifyLegacyFact ?? UNPROVED_LEGACY_FACT,
    );
    if (legacy.kind !== 'ok') {
      return legacy;
    }
    for (const contribution of legacy.value) {
      const added = projector.add({
        attemptId: contribution.attemptId,
        stableBudgetKey,
        metric: definition.metric,
        quantity: contribution.quantity,
        unresolved: false,
        inPeriod: contribution.inPeriod,
      });
      if (added.kind !== 'ok') {
        return added;
      }
    }

    const generic = await projectNewUsageLocked(tx, {
      scope: request.scope,
      scopeKey: request.scopeKey,
      definition,
      dbNowMs: nowMs,
    });
    if (generic.kind !== 'ok') {
      return generic;
    }
    for (const contribution of generic.value.settled) {
      const added = projector.add({
        attemptId: contribution.attemptId,
        stableBudgetKey,
        metric: definition.metric,
        quantity: contribution.quantity,
        unresolved: false,
        inPeriod: contribution.inPeriod,
      });
      if (added.kind !== 'ok') {
        return added;
      }
    }
    for (const exposure of generic.value.unresolved) {
      const added = projector.add({
        attemptId: exposure.attemptId,
        stableBudgetKey,
        metric: definition.metric,
        quantity: exposure.quantity,
        unresolved: true,
        inPeriod: true,
      });
      if (added.kind !== 'ok') {
        return added;
      }
    }

    const allocationRows = await tx
      .select({
        attemptId: inferenceUsageAllocation.attemptId,
        budgetId: inferenceUsageAllocation.budgetId,
        operationId: inferenceUsageAllocation.operationId,
        state: inferenceUsageAllocation.state,
        dispatchAt: inferenceUsageAllocation.dispatchAt,
        actualQuantity: inferenceUsageAllocation.actualQuantity,
        reservedQuantity: inferenceUsageAllocation.reservedQuantity,
      })
      .from(inferenceUsageAllocation)
      .where(
        and(
          eq(inferenceUsageAllocation.scope, request.scope),
          eq(inferenceUsageAllocation.scopeKey, request.scopeKey),
          eq(inferenceUsageAllocation.budgetId, definition.id),
          eq(inferenceUsageAllocation.metric, definition.metric),
        ),
      )
      .limit(CANDIDATE_FETCH_LIMIT);
    if (allocationRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const allocation of allocationRows) {
      if (
        allocation.state === 'settled' &&
        allocation.actualQuantity === null
      ) {
        return refused('invalid-history');
      }
      if (
        UNRESOLVED_ATTEMPT_STATES.has(allocation.state) &&
        allocation.dispatchAt !== null &&
        safeInstantMs(allocation.dispatchAt) === null
      ) {
        return refused('invalid-history');
      }
    }

    const windowRows = await tx
      .select({
        operationId: inferenceOperationWindow.operationId,
        budgetId: inferenceOperationWindow.budgetId,
        pendingQuantity: inferenceOperationWindow.pendingQuantity,
        unallocatedQuantity: inferenceOperationWindow.unallocatedQuantity,
        actualQuantity: inferenceOperationWindow.actualQuantity,
      })
      .from(inferenceOperationWindow)
      .where(
        and(
          windowScopePredicate(request.scope, request.scopeKey),
          eq(inferenceOperationWindow.budgetId, definition.id),
          eq(inferenceOperationWindow.metric, definition.metric),
        ),
      )
      .limit(CANDIDATE_FETCH_LIMIT);
    if (windowRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const windowRow of windowRows) {
      const pending = checkedAdd(
        windowRow.pendingQuantity,
        windowRow.unallocatedQuantity,
      );
      if (pending.kind === 'overflow') {
        return refused('invalid-history');
      }
      if (pending.value > 0n) {
        const activeOp = await tx
          .select({ state: inferenceOperation.state })
          .from(inferenceOperation)
          .where(eq(inferenceOperation.id, windowRow.operationId))
          .limit(1);
        if (
          activeOp.length === 1 &&
          OPEN_OPERATION_STATES.has(activeOp[0]!.state)
        ) {
          const otherActive = await tx
            .select({ id: inferenceOperation.id })
            .from(inferenceOperation)
            .where(
              and(
                newOperationScopePredicate(request.scope, request.scopeKey),
                inArray(
                  inferenceOperation.state,
                  Array.from(OPEN_OPERATION_STATES) as Array<
                    'open' | 'held' | 'uncertain'
                  >,
                ),
              ),
            )
            .limit(2);
          if (otherActive.length > 1) {
            return refused('unresolved-liability');
          }
        }
      }
    }
  }

  const legacyAllocationProbe = await tx
    .select({ attemptId: storytellerUsageAllocation.attemptId })
    .from(storytellerUsageAllocation)
    .where(
      and(
        eq(storytellerUsageAllocation.scope, request.scope),
        eq(storytellerUsageAllocation.scopeKey, request.scopeKey),
      ),
    )
    .limit(CANDIDATE_FETCH_LIMIT);
  if (legacyAllocationProbe.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }

  return ok();
}

export function createScopePublicationHistoryVerifier(
  verifyLegacyFact: LegacyHistoricalFactVerifier | null,
): ScopePublicationHistoryVerifier {
  return (tx, request) =>
    verifyBoundedHistory(tx, request, verifyLegacyFact);
}

export const verifyScopePublicationHistory: ScopePublicationHistoryVerifier =
  createScopePublicationHistoryVerifier(null);

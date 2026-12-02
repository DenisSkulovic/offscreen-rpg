import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerOperation,
  storytellerRun,
  storytellerUsageAllocation,
} from '@offscreen/story-persistence/storyteller';
import type {
  BudgetScopeKeyV1,
  BudgetScopeV1,
  BudgetScopeSnapshotV1,
  BudgetSelectorV1,
  UsageBudgetPolicyV1,
  UsageBudgetRetirementV1,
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
} from '../contracts.js';
import { sha256CanonicalJson } from '../encoding.js';
import type { VerifyLegacyFact } from './legacy-cutover.js';
import {
  CANDIDATE_FETCH_LIMIT,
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
} from '../schema/operations.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from '../schema/allocations.js';
import { semanticDefinitionKey } from '../authority/scope-policies.js';
import type {
  ScopePublicationHistoryRequest,
  ScopePublicationHistoryVerifier,
} from '../authority/scope-policies.js';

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

const UNRESOLVED_ATTEMPT_STATE_LIST = ['reserved', 'dispatched', 'uncertain'] as const;
const ACTIVE_INFERENCE_STATE_LIST = ['open', 'held', 'uncertain'] as const;
const NONTERMINAL_PAYABLE_STATE_LIST = ['open', 'uncertain'] as const;

/**
 * Lane-wide retirement quiescence under the caller's financial lock. Bounded
 * existence probes only; any hit is an unresolved liability. No scope, account,
 * story, selector or age filter applies. Mirrors legacy-cutover.ts::verifyQuiescence
 * (private there) and adds the inference window pending/unallocated probe.
 * Probe selects use the `probeId` alias.
 */
async function verifyLaneQuiescence(tx: Transaction): Promise<Result<void>> {
  const legacyAttempts = await tx
    .select({ probeId: storytellerAttempt.id })
    .from(storytellerAttempt)
    .where(inArray(storytellerAttempt.state, [...UNRESOLVED_ATTEMPT_STATE_LIST]))
    .limit(2);
  if (legacyAttempts.length > 0) {
    return refused('unresolved-liability');
  }
  const newAttempts = await tx
    .select({ probeId: inferenceAttempt.id })
    .from(inferenceAttempt)
    .where(inArray(inferenceAttempt.state, [...UNRESOLVED_ATTEMPT_STATE_LIST]))
    .limit(2);
  if (newAttempts.length > 0) {
    return refused('unresolved-liability');
  }
  const payable = await tx
    .select({ probeId: storytellerOperation.generationId })
    .from(storytellerOperation)
    .where(inArray(storytellerOperation.state, [...NONTERMINAL_PAYABLE_STATE_LIST]))
    .limit(2);
  if (payable.length > 0) {
    return refused('unresolved-liability');
  }
  const active = await tx
    .select({ probeId: inferenceOperation.id })
    .from(inferenceOperation)
    .where(inArray(inferenceOperation.state, [...ACTIVE_INFERENCE_STATE_LIST]))
    .limit(2);
  if (active.length > 0) {
    return refused('unresolved-liability');
  }
  const windows = await tx
    .select({ probeId: inferenceOperationWindow.operationId })
    .from(inferenceOperationWindow)
    .where(
      or(
        sql`${inferenceOperationWindow.pendingQuantity} > 0`,
        sql`${inferenceOperationWindow.unallocatedQuantity} > 0`,
      ),
    )
    .limit(2);
  if (windows.length > 0) {
    return refused('unresolved-liability');
  }
  const funding = await tx
    .select({ probeId: storytellerFunding.id })
    .from(storytellerFunding)
    .where(sql`${storytellerFunding.reservedMicrousd} > 0`)
    .limit(2);
  if (funding.length > 0) {
    return refused('unresolved-liability');
  }
  const runs = await tx
    .select({ probeId: storytellerRun.id })
    .from(storytellerRun)
    .where(sql`${storytellerRun.reservedMicrousd} > 0`)
    .limit(2);
  if (runs.length > 0) {
    return refused('unresolved-liability');
  }
  return ok();
}

/**
 * Transition candidates: newly added markers, plus retained markers whose semantic
 * key matches a newly introduced active ID. Deduplicated by retired ID. Retained
 * markers alone never create a candidate.
 */
export function retirementCandidates(
  previous: BudgetScopeSnapshotV1 | null,
  next: BudgetScopeSnapshotV1,
): readonly UsageBudgetRetirementV1[] {
  const previousRetiredIds = new Set(
    (previous?.retired ?? []).map((entry) => entry.definition.id),
  );
  const previousActiveIds = new Set(
    (previous?.definitions ?? []).map((definition) => definition.id),
  );
  const newActiveKeys = new Set(
    next.definitions
      .filter((definition) => !previousActiveIds.has(definition.id))
      .map((definition) => semanticDefinitionKey(definition)),
  );
  const byId = new Map<string, UsageBudgetRetirementV1>();
  for (const entry of next.retired) {
    const id = entry.definition.id;
    const isNew = !previousRetiredIds.has(id);
    if (isNew || newActiveKeys.has(semanticDefinitionKey(entry.definition))) {
      byId.set(id, entry);
    }
  }
  return [...byId.values()];
}

/**
 * Scope-specific expiry for each candidate after lane quiescence: every original
 * fact is verified by the shared IF18 projections (legacy verifier / new settled
 * validator) before selector or period filtering; any attributable fact in the
 * candidate's current window, even zero-charge, refuses. Unknown attribution or
 * malformed rows refuse invalid-history via the shared projection.
 */
async function verifyRetirementExpiry(
  tx: Transaction,
  request: ScopePublicationHistoryRequest,
  candidates: readonly UsageBudgetRetirementV1[],
  nowMs: number,
  verifyLegacyFact: LegacyHistoricalFactVerifier | null,
): Promise<Result<void>> {
  for (const entry of candidates) {
    const definition = entry.definition;
    if (!definitionAppliesToScope(definition, request.scope, request.scopeKey)) {
      continue;
    }
    const input = {
      scope: request.scope,
      scopeKey: request.scopeKey,
      definition,
      dbNowMs: nowMs,
    };
    const legacy = await projectLegacyUsageLocked(
      tx,
      input,
      verifyLegacyFact ?? UNPROVED_LEGACY_FACT,
    );
    if (legacy.kind !== 'ok') {
      return legacy;
    }
    if (legacy.value.some((fact) => fact.inPeriod)) {
      return refused('unresolved-liability');
    }
    const generic = await projectNewUsageLocked(tx, input);
    if (generic.kind !== 'ok') {
      return generic;
    }
    if (
      generic.value.unresolved.length > 0 ||
      generic.value.settled.some((fact) => fact.inPeriod)
    ) {
      return refused('unresolved-liability');
    }
  }
  return ok();
}

async function verifyBoundedHistory(
  tx: Transaction,
  request: ScopePublicationHistoryRequest,
  verifyLegacyFact: LegacyHistoricalFactVerifier | null,
): Promise<Result<void>> {
  const nowMs = request.dbNowMs ?? (await readDatabaseClockMs(tx));
  if (nowMs === null || !Number.isSafeInteger(nowMs) || nowMs < 0) {
    return refused('invalid-history');
  }

  const definitions = request.nextSnapshot.definitions.filter((definition) =>
    definitionAppliesToScope(definition, request.scope, request.scopeKey),
  );

  const candidates = retirementCandidates(
    request.previousSnapshot,
    request.nextSnapshot,
  );
  if (candidates.length > 0) {
    const lane = await verifyLaneQuiescence(tx);
    if (lane.kind !== 'ok') {
      return lane;
    }
    const expiry = await verifyRetirementExpiry(
      tx,
      request,
      candidates,
      nowMs,
      verifyLegacyFact,
    );
    if (expiry.kind !== 'ok') {
      return expiry;
    }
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

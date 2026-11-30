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
  LegacyFactEvidence,
  LegacyFactVerification,
  Result,
} from './contracts.js';
import { sha256CanonicalJson } from './encoding.js';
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

export type LegacyHistoricalFactVerifier = (
  evidence: LegacyFactEvidence,
) => Promise<LegacyFactVerification>;

const MAX_HISTORY_CANDIDATES = 10_000;
const CANDIDATE_FETCH_LIMIT = MAX_HISTORY_CANDIDATES + 1;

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

function selectorMatches(
  selector: BudgetSelectorV1 | undefined,
  classification: UsageClassificationV1,
): boolean {
  if (!selector) {
    return true;
  }
  if (
    selector.capability !== undefined &&
    selector.capability !== classification.capability
  ) {
    return false;
  }
  if (selector.route !== undefined && selector.route !== classification.route) {
    return false;
  }
  if (selector.model !== undefined && selector.model !== classification.model) {
    return false;
  }
  if (
    selector.provider !== undefined &&
    selector.provider !== classification.provider
  ) {
    return false;
  }
  if (
    selector.purpose !== undefined &&
    selector.purpose !== classification.purpose
  ) {
    return false;
  }
  return true;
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

function safeInstantMs(value: Date | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const ms = value.getTime();
  if (!Number.isSafeInteger(ms)) {
    return null;
  }
  return ms;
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

function metricQuantityFromLegacyAttempt(
  metric: UsageMetricNameV1,
  row: typeof storytellerAttempt.$inferSelect,
): bigint | null {
  switch (metric) {
    case 'requests':
      return row.state === 'settled' || row.state === 'unsent' ? 1n : null;
    case 'input_tokens':
      return row.promptTokens === null || row.promptTokens === undefined
        ? null
        : BigInt(row.promptTokens);
    case 'generated_tokens':
      return row.completionTokens === null || row.completionTokens === undefined
        ? null
        : BigInt(row.completionTokens);
    case 'microusd':
      return row.chargedMicrousd === null || row.chargedMicrousd === undefined
        ? null
        : row.chargedMicrousd;
    case 'background_jobs':
      return 0n;
    default:
      return null;
  }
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

function metricQuantityFromNewAttempt(
  metric: UsageMetricNameV1,
  row: typeof inferenceAttempt.$inferSelect,
): bigint | null {
  switch (metric) {
    case 'requests':
      return row.actualRequests ?? null;
    case 'input_tokens':
      return row.actualInputTokens ?? null;
    case 'generated_tokens':
      return row.actualGeneratedTokens ?? null;
    case 'microusd':
      return row.actualMicrousd ?? null;
    case 'background_jobs':
      return row.actualBackgroundJobs ?? null;
    default:
      return null;
  }
}

function legacyClassificationFromAttempt(
  row: typeof storytellerAttempt.$inferSelect,
  routeId: string,
): UsageClassificationV1 | null {
  if (!routeId) {
    return null;
  }
  return {
    capability: 'text.generate',
    route: routeId,
    model: row.requestedModel,
    provider: row.requestedProvider,
    purpose: row.purpose,
    accountId: row.accountId,
    storyId: row.storyId,
  };
}

function classificationFromOperationPlan(
  operation: typeof inferenceOperation.$inferSelect,
): UsageClassificationV1 | null {
  if (typeof operation.plan !== 'object' || operation.plan === null) {
    return null;
  }
  const plan = operation.plan as {
    classification?: UsageClassificationV1;
  };
  if (!plan.classification) {
    return null;
  }
  const c = plan.classification;
  if (c.accountId !== operation.accountId) {
    return null;
  }
  if (c.storyId !== operation.storyId) {
    return null;
  }
  if (c.purpose !== operation.purpose) {
    return null;
  }
  return {
    capability: c.capability,
    route: c.route,
    model: c.model,
    provider: c.provider,
    purpose: c.purpose,
    accountId: c.accountId,
    storyId: c.storyId,
  };
}

async function readDbNowMs(tx: Transaction): Promise<number | null> {
  const [clock] = await tx
    .select({ now: sql<Date>`clock_timestamp()` })
    .from(inferenceOperation)
    .limit(1);
  if (!clock) {
    const [legacyClock] = await tx
      .select({ now: sql<Date>`clock_timestamp()` })
      .from(storytellerAttempt)
      .limit(1);
    if (!legacyClock) {
      return Date.now();
    }
    return safeInstantMs(legacyClock.now);
  }
  return safeInstantMs(clock.now);
}

function legacyScopePredicate(
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
) {
  if (scope === 'platform') {
    return sql`true`;
  }
  if (scope === 'account') {
    return eq(storytellerAttempt.accountId, scopeKey);
  }
  return or(
    eq(storytellerAttempt.storyId, scopeKey),
    isNull(storytellerAttempt.storyId),
  );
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

async function legacyAttemptHasContradictoryReceipt(
  tx: Transaction,
  attemptId: string,
): Promise<boolean> {
  const [claim] = await tx
    .select({ legacyAttemptId: inferenceGenerationClaim.legacyAttemptId })
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.legacyAttemptId, attemptId))
    .limit(1);
  return claim !== undefined;
}

function qualifiesExcludedLegacyUnsent(
  row: typeof storytellerAttempt.$inferSelect,
  hasContradictoryReceipt: boolean,
): boolean {
  if (row.state !== 'unsent') {
    return false;
  }
  if (row.dispatchedAt !== null) {
    return false;
  }
  if (row.chargedMicrousd === null || row.chargedMicrousd !== 0n) {
    return false;
  }
  if (hasContradictoryReceipt) {
    return false;
  }
  return true;
}

function countableNewAttemptState(state: string): boolean {
  if (UNRESOLVED_ATTEMPT_STATES.has(state)) {
    return true;
  }
  if (state === 'settled' || state === 'unsent') {
    return true;
  }
  return false;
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
  const nowMs = await readDbNowMs(tx);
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
    const period = periodAt(definition.window, nowMs);

    const legacyRows = await tx
      .select()
      .from(storytellerAttempt)
      .where(legacyScopePredicate(request.scope, request.scopeKey))
      .limit(CANDIDATE_FETCH_LIMIT);
    if (legacyRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const row of legacyRows) {
      if (request.scope === 'story' && row.storyId === null) {
        return refused('invalid-history');
      }

      const hasReceipt = await legacyAttemptHasContradictoryReceipt(tx, row.id);
      if (qualifiesExcludedLegacyUnsent(row, hasReceipt)) {
        continue;
      }

      if (UNRESOLVED_ATTEMPT_STATES.has(row.state)) {
        return refused('unresolved-liability');
      }

      if (row.state === 'settled') {
        if (verifyLegacyFact === null) {
          return refused('invalid-history');
        }
        const dispatchAtMs = safeInstantMs(row.dispatchedAt);
        if (dispatchAtMs === null) {
          return refused('invalid-history');
        }
        const quantity = metricQuantityFromLegacyAttempt(definition.metric, row);
        if (quantity === null) {
          return refused('invalid-history');
        }
        if (quantity === 0n && row.chargedMicrousd === 0n) {
          return refused('invalid-history');
        }

        const routeId =
          typeof row.policy === 'object' &&
          row.policy !== null &&
          'routeId' in row.policy &&
          typeof (row.policy as { routeId?: unknown }).routeId === 'string'
            ? (row.policy as { routeId: string }).routeId
            : '';
        const classification = legacyClassificationFromAttempt(row, routeId);
        if (classification === null) {
          return refused('invalid-history');
        }
        if (!selectorMatches(definition.selector, classification)) {
          continue;
        }

        const evidence: LegacyFactEvidence = {
          legacyAttemptId: row.id,
          originalRowDigest: '',
          classification,
          dispatchAtMs,
          actual: {
            requests: '1',
            input_tokens: String(row.promptTokens ?? 0),
            generated_tokens: String(row.completionTokens ?? 0),
            microusd: String(row.chargedMicrousd ?? 0),
            background_jobs: '0',
          },
          provenanceDigest: '',
          issuer: row.providerId,
          externalGenerationId: null,
        };

        const verification = await verifyLegacyFact(evidence);
        if (verification.kind === 'unproved') {
          return refused('invalid-history');
        }

        const inPeriod = containsDispatch(
          definition.window,
          period,
          dispatchAtMs,
          nowMs,
        );
        const contrib: ProjectedContribution = {
          attemptId: row.id,
          stableBudgetKey,
          metric: definition.metric,
          quantity:
            definition.metric === 'requests'
              ? 1n
              : quantity,
          unresolved: false,
          inPeriod,
        };
        const added = projector.add(contrib);
        if (added.kind !== 'ok') {
          return added;
        }
        continue;
      }

      return refused('invalid-history');
    }

    const newRows = await tx
      .select({
        attempt: inferenceAttempt,
        operation: inferenceOperation,
      })
      .from(inferenceAttempt)
      .innerJoin(
        inferenceOperation,
        eq(inferenceAttempt.operationId, inferenceOperation.id),
      )
      .where(newOperationScopePredicate(request.scope, request.scopeKey))
      .limit(CANDIDATE_FETCH_LIMIT);
    if (newRows.length > MAX_HISTORY_CANDIDATES) {
      return refused('invalid-history');
    }

    for (const { attempt, operation } of newRows) {
      if (request.scope === 'story' && operation.storyId === null) {
        return refused('invalid-history');
      }
      if (!countableNewAttemptState(attempt.state)) {
        return refused('invalid-history');
      }

      if (UNRESOLVED_ATTEMPT_STATES.has(attempt.state)) {
        const classification = classificationFromOperationPlan(operation);
        if (classification === null) {
          return refused('invalid-history');
        }
        if (!selectorMatches(definition.selector, classification)) {
          continue;
        }

        const reservationQuantity = unresolvedReservationQuantity(
          definition.metric,
          attempt,
        );
        if (reservationQuantity === null) {
          return refused('invalid-history');
        }

        const dispatchAtMs = safeInstantMs(attempt.dispatchAt);
        const inPeriod =
          dispatchAtMs !== null &&
          containsDispatch(definition.window, period, dispatchAtMs, nowMs);

        const added = projector.add({
          attemptId: attempt.id,
          stableBudgetKey,
          metric: definition.metric,
          quantity: reservationQuantity,
          unresolved: true,
          inPeriod,
        });
        if (added.kind !== 'ok') {
          return added;
        }
        continue;
      }

      if (attempt.state === 'unsent') {
        continue;
      }

      if (attempt.state !== 'settled') {
        return refused('invalid-history');
      }
      if (attempt.dispatchHash === null || attempt.dispatchAt === null) {
        return refused('invalid-history');
      }

      const classification = classificationFromOperationPlan(operation);
      if (classification === null) {
        return refused('invalid-history');
      }
      if (!selectorMatches(definition.selector, classification)) {
        continue;
      }

      const quantity = metricQuantityFromNewAttempt(definition.metric, attempt);
      if (quantity === null) {
        return refused('invalid-history');
      }
      const dispatchAtMs = safeInstantMs(attempt.dispatchAt);
      if (dispatchAtMs === null) {
        return refused('invalid-history');
      }

      const inPeriod = containsDispatch(
        definition.window,
        period,
        dispatchAtMs,
        nowMs,
      );
      const contrib: ProjectedContribution = {
        attemptId: attempt.id,
        stableBudgetKey,
        metric: definition.metric,
        quantity:
          definition.metric === 'requests' && quantity === 0n
            ? 1n
            : quantity,
        unresolved: false,
        inPeriod,
      };
      const added = projector.add(contrib);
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

import { eq, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { storytellerAttempt } from '@offscreen/story-persistence/storyteller';
import type {
  BudgetScopeKeyV1,
  BudgetScopeV1,
  BudgetSelectorV1,
  UsageBudgetPolicyV1,
  UsageClassificationV1,
} from '@offscreen/usage-policy/budget-policy';
import { containsDispatch, periodAt } from '@offscreen/usage-policy/budget-policy';
import type { CustodyCode, Result } from '../contracts.js';
import {
  EncodingError,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from '../encoding.js';
import {
  resolveLegacyFactLocked,
  type VerifyLegacyFact,
} from './legacy-cutover.js';
import { inferenceGenerationClaim } from '../schema/allocations.js';
import { inferencePaidLane } from '../schema/authority.js';

export const MAX_HISTORY_CANDIDATES = 10_000;
export const CANDIDATE_FETCH_LIMIT = MAX_HISTORY_CANDIDATES + 1;

const UNRESOLVED_LEGACY_STATES = new Set(['reserved', 'dispatched', 'uncertain']);
const LANE_MODES = new Set(['disabled', 'legacy-retained', 'new-exclusive']);

/** Immutable per-attempt projection of one verified original fact for one definition. */
export type HistoricalContribution = Readonly<{
  attemptId: string;
  quantity: bigint;
  dispatchAtMs: number;
  inPeriod: boolean;
}>;

export type LegacyProjectionInput = Readonly<{
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  definition: UsageBudgetPolicyV1;
  dbNowMs: number;
}>;

function refused(code: CustodyCode): Result<never> {
  return { kind: 'refused', code };
}

export function safeInstantMs(value: Date | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const ms = value.getTime();
  if (!Number.isSafeInteger(ms)) {
    return null;
  }
  return ms;
}

export function selectorMatches(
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

export function legacyScopePredicate(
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

async function readOwnClaim(
  tx: Transaction,
  attemptId: string,
): Promise<Result<typeof inferenceGenerationClaim.$inferSelect | null>> {
  const claims = await tx
    .select()
    .from(inferenceGenerationClaim)
    .where(eq(inferenceGenerationClaim.legacyAttemptId, attemptId))
    .limit(2);
  if (claims.length > 1) {
    return refused('conflict');
  }
  return { kind: 'ok', value: claims[0] ?? null };
}

async function readActivated(tx: Transaction): Promise<Result<boolean>> {
  const lanes = await tx
    .select()
    .from(inferencePaidLane)
    .where(eq(inferencePaidLane.id, 'primary'))
    .limit(2);
  if (lanes.length !== 1) {
    return refused('invalid-history');
  }
  const lane = lanes[0]!;
  if (!LANE_MODES.has(lane.mode)) {
    return refused('invalid-history');
  }
  if (lane.mode === 'new-exclusive' && lane.activationReceipt == null) {
    return refused('invalid-history');
  }
  return { kind: 'ok', value: lane.activationReceipt != null };
}

function claimMatchesEvidence(
  claim: typeof inferenceGenerationClaim.$inferSelect,
  attemptId: string,
  evidence: { issuer: string | null; externalGenerationId: string | null },
  evidenceDigest: string,
): boolean {
  if (
    evidence.issuer === null ||
    evidence.externalGenerationId === null ||
    claim.legacyAttemptId !== attemptId ||
    claim.attemptId !== null ||
    claim.issuerNamespace !== evidence.issuer ||
    !claim.externalGenerationId.equals(
      Buffer.from(evidence.externalGenerationId, 'utf8'),
    ) ||
    claim.correlationHash !== evidenceDigest
  ) {
    return false;
  }
  try {
    return sha256CanonicalJson(claim.provenance) === evidenceDigest;
  } catch {
    return false;
  }
}

/**
 * Projects every original legacy attempt for one definition. Verification of every
 * settled row happens before selector or period filtering; any failure refuses the
 * whole projection (no partial totals). Requires the caller's financial lock/session.
 */
export async function projectLegacyUsageLocked(
  tx: Transaction,
  input: LegacyProjectionInput,
  verifyLegacyFact: VerifyLegacyFact,
): Promise<Result<readonly HistoricalContribution[]>> {
  const { scope, scopeKey, definition, dbNowMs } = input;
  if (!Number.isSafeInteger(dbNowMs) || dbNowMs < 0) {
    return refused('invalid-history');
  }
  const rows = await tx
    .select()
    .from(storytellerAttempt)
    .where(legacyScopePredicate(scope, scopeKey))
    .limit(CANDIDATE_FETCH_LIMIT);
  if (rows.length > MAX_HISTORY_CANDIDATES) {
    return refused('invalid-history');
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) {
      return refused('conflict');
    }
    seen.add(row.id);
  }

  let period: ReturnType<typeof periodAt>;
  try {
    period = periodAt(definition.window, dbNowMs);
  } catch {
    return refused('invalid-history');
  }

  let activated: boolean | null = null;
  const contributions: HistoricalContribution[] = [];

  for (const row of rows) {
    if (scope === 'story' && row.storyId === null) {
      return refused('invalid-history');
    }
    if (UNRESOLVED_LEGACY_STATES.has(row.state)) {
      return refused('unresolved-liability');
    }
    if (row.state === 'unsent') {
      const claim = await readOwnClaim(tx, row.id);
      if (claim.kind !== 'ok') {
        return claim;
      }
      if (
        row.dispatchedAt !== null ||
        row.chargedMicrousd === null ||
        row.chargedMicrousd !== 0n ||
        row.providerId !== null ||
        claim.value !== null
      ) {
        return refused('invalid-history');
      }
      continue;
    }
    if (row.state !== 'settled') {
      return refused('invalid-history');
    }

    const resolved = await resolveLegacyFactLocked(tx, row, verifyLegacyFact);
    if (resolved.kind !== 'ok') {
      return resolved;
    }
    const fact = resolved.value;
    const evidence = fact.evidence;
    const dispatchAtMs = evidence.dispatchAtMs;
    if (
      !Number.isSafeInteger(dispatchAtMs) ||
      dispatchAtMs < 0 ||
      dispatchAtMs > dbNowMs
    ) {
      return refused('invalid-history');
    }

    const claim = await readOwnClaim(tx, row.id);
    if (claim.kind !== 'ok') {
      return claim;
    }
    if (activated === null) {
      const lane = await readActivated(tx);
      if (lane.kind !== 'ok') {
        return lane;
      }
      activated = lane.value;
    }
    if (fact.kind === 'provider-free') {
      if (claim.value !== null) {
        return refused('conflict');
      }
    } else {
      let evidenceDigest: string;
      try {
        evidenceDigest = sha256CanonicalJson(evidence);
      } catch {
        return refused('invalid-history');
      }
      if (claim.value === null) {
        if (activated) {
          return refused('invalid-history');
        }
      } else if (!claimMatchesEvidence(claim.value, row.id, evidence, evidenceDigest)) {
        return refused('conflict');
      }
    }

    let quantity: bigint;
    try {
      quantity = parseCanonicalUnsignedDecimal(evidence.actual[definition.metric]);
    } catch (error) {
      if (error instanceof EncodingError) {
        return refused('invalid-history');
      }
      throw error;
    }
    if (!selectorMatches(definition.selector, evidence.classification)) {
      continue;
    }
    contributions.push(
      Object.freeze({
        attemptId: row.id,
        quantity,
        dispatchAtMs,
        inPeriod: containsDispatch(
          definition.window,
          period,
          dispatchAtMs,
          dbNowMs,
        ),
      }),
    );
  }
  return { kind: 'ok', value: Object.freeze(contributions) };
}

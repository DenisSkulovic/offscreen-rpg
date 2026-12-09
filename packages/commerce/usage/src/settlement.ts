import { randomUUID } from 'node:crypto';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  findLane,
  findOperationById,
  readTotals,
  sampleNow,
  type AttemptRow,
  type Db,
  type LaneRow,
  type OperationRow,
  type Tx,
} from './db/queries.js';
import {
  assertActive,
  committedValue,
  denied,
  financeTransaction,
  Rollback,
  type FinanceLock,
  type CommitUnknown,
  type Conflict,
  type Refusal,
} from './composition/finance.js';
import { requireRun, type RunRef } from './composition/run.js';
import { usageAttempt, usageObservation } from './db/tables.js';
import {
  canonicalDecimal,
  microusdCeil,
  parseDecimal,
  type Decimal,
} from './money.js';
import {
  canonicalDigest,
  evidenceSchema,
  observationSchema,
  quoteSchema,
  type Observation,
} from './schemas.js';

/*
 * Exact settlement and immutable observations (T05). Every transition is SQL
 * only, takes the finance lock first, performs no network call and never opens a
 * nested transaction, so the runtime path and the protected reconcile command in
 * admin.ts share `applyObservation` inside one native transaction. Nothing here
 * can authorize or perform a send; evidence is facts, never permission. An
 * original claim or booked amount is never overwritten: a contradiction appends a
 * sticky hold observation instead.
 */

/* ---------- Results and transaction runner ---------- */

type Evidence = Observation['evidence'];

export {
  denied,
  Rollback,
  type CommitUnknown,
  type Conflict,
  type Refusal,
} from './composition/finance.js';

/**
 * One finance transaction for the runtime observation path and the operator
 * commands: `financeTransaction` takes the lock first; the typed failures map onto
 * each caller's result union.
 */
export async function runTransaction<T extends { readonly status: string }>(
  db: Db,
  work: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T | Refusal | Conflict | CommitUnknown> {
  return committedValue<T, Refusal | Conflict | CommitUnknown>(
    await financeTransaction(db, work),
  );
}

/* ---------- Hold reasons ---------- */

export const HOLD_REASONS = [
  'not_final',
  'missing_effect_id',
  'malformed_evidence',
  'missing_metering',
  'overrun',
  'route_anomaly',
  'effect_conflict',
  'amount_conflict',
  'state_mismatch',
  'reported_conflict',
] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

const CONFLICT_REASONS: ReadonlySet<HoldReason> = new Set([
  'effect_conflict',
  'amount_conflict',
  'state_mismatch',
  'reported_conflict',
]);

/** Stored kind of a hold observation; conflicts surface as the `conflict` disposition. */
export const holdKind = (reason: HoldReason): 'conflict' | 'uncertain' =>
  CONFLICT_REASONS.has(reason) ? 'conflict' : 'uncertain';

export const HOLD_REASON_MEASUREMENT = 'hold_reason';

export function isHoldReason(value: unknown): value is HoldReason {
  return HOLD_REASONS.some((reason) => reason === value);
}

/** The bounded sanitized reason carried by a stored hold observation, if any. */
export function holdReasonOf(evidence: unknown): HoldReason | undefined {
  const parsed = evidenceSchema.safeParse(evidence);
  if (!parsed.success) {
    return undefined;
  }
  const entry = parsed.data.measurements.find(
    (item) => item.name === HOLD_REASON_MEASUREMENT && item.state === 'known',
  );
  return entry !== undefined &&
    entry.state === 'known' &&
    isHoldReason(entry.value)
    ? entry.value
    : undefined;
}

/* ---------- Pure decisions (specification the SQL path follows) ---------- */

export type AttemptState = AttemptRow['state'];

export interface EffectTriplet {
  readonly issuer: string;
  readonly billingNamespace: string;
  readonly providerEffectId: string;
}

export type EffectClaim =
  /** Neither the attempt nor the evidence names an external effect. */
  | 'none'
  /** Evidence names an effect nobody else holds; assign it once. */
  | 'assign'
  /** Evidence repeats the attempt's stored effect exactly. */
  | 'same'
  /** The attempt holds an effect but the evidence carries none. */
  | 'stored_only'
  /** Another attempt already holds this external effect. */
  | 'other_attempt'
  /** The attempt already holds a different effect. */
  | 'different_own';

export function claimOf(
  stored: EffectTriplet | null,
  evidence: EffectTriplet | null,
  heldByOtherAttempt: boolean,
): EffectClaim {
  if (evidence === null) {
    return stored === null ? 'none' : 'stored_only';
  }
  if (stored !== null) {
    return stored.issuer === evidence.issuer &&
      stored.billingNamespace === evidence.billingNamespace &&
      stored.providerEffectId === evidence.providerEffectId
      ? 'same'
      : 'different_own';
  }
  return heldByOtherAttempt ? 'other_attempt' : 'assign';
}

export interface FinalFacts {
  readonly state: AttemptState;
  readonly final: boolean;
  readonly amount: Decimal | undefined;
  readonly source: Observation['source'];
  readonly evidenceHasEffectId: boolean;
  readonly claim: EffectClaim;
  /** Operation closed (sender fenced) and a verified pre-send abort exists. */
  readonly zeroExceptionReady: boolean;
  readonly routeAnomaly: boolean;
  readonly missingMetering: boolean;
}

export interface FinalPlan {
  readonly action: 'book' | 'retain' | 'conflict';
  readonly assignEffect: boolean;
  readonly zeroException: boolean;
  readonly reasons: readonly HoldReason[];
}

/**
 * Decision for a final-charge observation on an unsettled attempt. A charge is
 * booked only for an attributable final receipt (exact effect ID) or the
 * protected fenced zero exception; a known final charge is booked regardless of
 * route anomaly or missing metering, which only add holds.
 */
export function planFinal(f: FinalFacts): FinalPlan {
  const retain = (reason: HoldReason): FinalPlan => ({
    action: 'retain',
    assignEffect: false,
    zeroException: false,
    reasons: [reason],
  });
  if (f.state === 'reserved' || f.state === 'released') {
    return {
      action: 'conflict',
      assignEffect: false,
      zeroException: false,
      reasons: ['state_mismatch'],
    };
  }
  if (f.claim === 'other_attempt' || f.claim === 'different_own') {
    return {
      action: 'conflict',
      assignEffect: false,
      zeroException: false,
      reasons: ['effect_conflict'],
    };
  }
  if (f.amount === undefined) {
    return retain('malformed_evidence');
  }
  if (!f.final) {
    return retain('not_final');
  }
  if (!f.evidenceHasEffectId) {
    const zero =
      f.source === 'operator' &&
      f.amount.coefficient === 0n &&
      f.claim === 'none' &&
      f.zeroExceptionReady;
    return zero
      ? {
          action: 'book',
          assignEffect: false,
          zeroException: true,
          reasons: [],
        }
      : retain('missing_effect_id');
  }
  const reasons: HoldReason[] = [];
  if (f.routeAnomaly) {
    reasons.push('route_anomaly');
  }
  if (f.missingMetering) {
    reasons.push('missing_metering');
  }
  return {
    action: 'book',
    assignEffect: f.claim === 'assign',
    zeroException: false,
    reasons,
  };
}

/** A repeated final receipt against an already settled attempt. */
export function planSettledRepeat(f: {
  readonly amountEqual: boolean | undefined;
  readonly claim: EffectClaim;
}): { readonly same: true } | { readonly reason: HoldReason } {
  if (f.amountEqual === undefined) {
    return { reason: 'malformed_evidence' };
  }
  if (f.claim === 'other_attempt' || f.claim === 'different_own') {
    return { reason: 'effect_conflict' };
  }
  return f.amountEqual ? { same: true } : { reason: 'amount_conflict' };
}

/** Partial, uncertain or known-noncharge evidence on an unsettled attempt. */
export function planNonFinal(f: {
  readonly state: AttemptState;
  readonly claim: EffectClaim;
}): {
  readonly toUncertain: boolean;
  readonly assignEffect: boolean;
  readonly reasons: readonly HoldReason[];
} {
  if (f.state === 'reserved' || f.state === 'released') {
    return {
      toUncertain: false,
      assignEffect: false,
      reasons: ['state_mismatch'],
    };
  }
  if (f.claim === 'other_attempt' || f.claim === 'different_own') {
    return {
      toUncertain: f.state === 'dispatch_committed',
      assignEffect: false,
      reasons: ['effect_conflict'],
    };
  }
  return {
    toUncertain: f.state === 'dispatch_committed',
    assignEffect: f.claim === 'assign' && f.state !== 'settled',
    reasons: [],
  };
}

/** Booked micro-USD exceeds the attempt bound or the operation's cap. */
export function isOverrun(input: {
  readonly bookedMicrousd: bigint;
  readonly reservedMicrousd: bigint;
  readonly settledTotalMicrousd: bigint;
  readonly capMicrousd: bigint;
}): boolean {
  return (
    input.bookedMicrousd > input.reservedMicrousd ||
    input.settledTotalMicrousd > input.capMicrousd
  );
}

/**
 * Required metering names missing from the evidence: every quoted native-unit
 * maximum that is known must be reported as a known measurement of that unit.
 */
export function missingMetering(
  quoted: readonly { readonly state: string; readonly unit: string }[],
  measurements: Evidence['measurements'],
): string[] {
  const missing: string[] = [];
  for (const item of quoted) {
    if (item.state !== 'known') {
      continue;
    }
    const reported = measurements.some(
      (entry) => entry.state === 'known' && entry.name === item.unit,
    );
    if (!reported) {
      missing.push(item.unit);
    }
  }
  return missing;
}

/* ---------- Correlation and evidence ---------- */

export const correlationSchema = z.strictObject({
  operationId: z.uuid(),
  physicalDispatchKey: z.string().min(1).max(256),
  logicalAttemptId: z.string().min(1).max(256),
  executionInvocationId: z.uuid(),
  routeId: z.string().min(1).max(256),
  issuer: z.string().min(1).max(256),
  billingNamespace: z.string().min(1).max(256),
});
export type Correlation = z.infer<typeof correlationSchema>;

/** Authentication of the evidence source, supplied only by trusted composition. */
export interface EvidenceAuthentication {
  readonly source: Observation['source'];
  readonly actorId: string;
  readonly attemptId: string;
  readonly correlation: Correlation;
  readonly evidenceDigest: string;
}

/**
 * Runs inside the finance transaction. Guard and runtime sources must be
 * authenticated to the exact binding; `operator` must be an actual protected
 * operator. Possession of a grant or permit is never an input.
 */
export interface TrustedEvidenceSource {
  authenticate(
    tx: Tx,
    request: EvidenceAuthentication,
  ): Promise<{ readonly ok: true } | { readonly ok: false }>;
}

export const observationDigest = (observation: Observation): string =>
  canonicalDigest({
    kind: observation.kind,
    evidence: observation.evidence,
    actorId: observation.actorId,
    source: observation.source,
  });

const invocationOf = (operation: OperationRow): string =>
  z
    .strictObject({ executionInvocationId: z.uuid() })
    .parse(operation.executionBinding).executionInvocationId;

export function storedCorrelation(
  operation: OperationRow,
  lane: LaneRow,
  attempt: AttemptRow,
): Correlation {
  return {
    operationId: operation.id,
    physicalDispatchKey: attempt.physicalDispatchKey,
    logicalAttemptId: attempt.logicalAttemptId,
    executionInvocationId: invocationOf(operation),
    routeId: operation.routeId,
    issuer: lane.issuer,
    billingNamespace: lane.billingNamespace,
  };
}

/** The four immutable identity fields of the evidence against a correlation. */
export function evidenceMatchesIdentity(
  evidence: Evidence,
  correlation: Correlation,
): boolean {
  return (
    evidence.operationId === correlation.operationId &&
    evidence.physicalDispatchKey === correlation.physicalDispatchKey &&
    evidence.logicalAttemptId === correlation.logicalAttemptId &&
    evidence.executionInvocationId === correlation.executionInvocationId
  );
}

const sameCorrelation = (a: Correlation, b: Correlation): boolean =>
  canonicalDigest(a) === canonicalDigest(b);

/** Exact amount, or undefined for absent or malformed text (never throws). */
function amountOf(evidence: Evidence): Decimal | undefined {
  if (evidence.amountLexeme === null) {
    return undefined;
  }
  try {
    return parseDecimal(evidence.amountLexeme);
  } catch {
    return undefined;
  }
}

/* ---------- Authoritative reads and appends under the lock ---------- */

export interface AttemptContext {
  readonly operation: OperationRow;
  readonly lane: LaneRow;
  readonly attempt: AttemptRow;
}

export async function loadAttemptContext(
  tx: Tx,
  attemptId: string,
): Promise<AttemptContext | undefined> {
  const [attempt] = await tx
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.id, attemptId));
  if (attempt === undefined) {
    return undefined;
  }
  const operation = await findOperationById(tx, attempt.operationId);
  const lane = await findLane(tx, attempt.laneId);
  if (operation === undefined || lane === undefined) {
    return undefined;
  }
  return { operation, lane, attempt };
}

async function findObservationId(
  tx: Tx,
  attemptId: string,
  digest: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: usageObservation.id })
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.attemptId, attemptId),
        eq(usageObservation.digest, digest),
      ),
    );
  return row?.id;
}

/** Append once; an exact canonical digest within the attempt returns the original. */
async function appendObservation(
  tx: Tx,
  row: typeof usageObservation.$inferInsert,
): Promise<string> {
  const existing = await findObservationId(tx, row.attemptId, row.digest);
  if (existing !== undefined) {
    return existing;
  }
  await tx.insert(usageObservation).values(row);
  return row.id;
}

async function hasObservation(
  tx: Tx,
  attemptId: string,
  where: { readonly kind?: Observation['kind']; readonly hold?: boolean },
): Promise<boolean> {
  const rows = await tx
    .select({ id: usageObservation.id })
    .from(usageObservation)
    .where(
      and(
        eq(usageObservation.attemptId, attemptId),
        where.kind === undefined
          ? undefined
          : eq(usageObservation.kind, where.kind),
        where.hold === undefined
          ? undefined
          : eq(usageObservation.requiresHold, where.hold),
      ),
    )
    .limit(1);
  return rows.length === 1;
}

async function effectHeldByOther(
  tx: Tx,
  attemptId: string,
  effect: EffectTriplet,
): Promise<boolean> {
  const rows = await tx
    .select({ id: usageAttempt.id })
    .from(usageAttempt)
    .where(
      and(
        eq(usageAttempt.effectIssuer, effect.issuer),
        eq(usageAttempt.billingNamespace, effect.billingNamespace),
        eq(usageAttempt.providerEffectId, effect.providerEffectId),
        ne(usageAttempt.id, attemptId),
      ),
    )
    .limit(1);
  return rows.length === 1;
}

const storedEffect = (attempt: AttemptRow): EffectTriplet | null =>
  attempt.providerEffectId === null ||
  attempt.effectIssuer === null ||
  attempt.billingNamespace === null
    ? null
    : {
        issuer: attempt.effectIssuer,
        billingNamespace: attempt.billingNamespace,
        providerEffectId: attempt.providerEffectId,
      };

const evidenceEffect = (evidence: Evidence): EffectTriplet | null =>
  evidence.providerEffectId === null
    ? null
    : {
        issuer: evidence.issuer,
        billingNamespace: evidence.billingNamespace,
        providerEffectId: evidence.providerEffectId,
      };

/* ---------- Applying one observation ---------- */

export interface Applied {
  readonly status: 'applied';
  readonly attemptId: string;
  readonly observationId: string;
  readonly state: AttemptState;
  /** Any hold observation exists for this attempt. */
  readonly held: boolean;
  /** The same evidence had already been recorded; nothing was changed. */
  readonly replay: boolean;
}

/** A contradiction was recorded as a sticky incident; the original is preserved. */
export interface ConflictRecorded {
  readonly status: 'conflict';
  readonly attemptId: string;
  readonly observationId: string;
  readonly held: true;
}

export type ApplyOutcome = Applied | ConflictRecorded | Refusal;

async function finish(
  tx: Tx,
  attemptId: string,
  observationId: string,
  replay: boolean,
  conflicted: boolean,
): Promise<Applied | ConflictRecorded> {
  if (conflicted) {
    return { status: 'conflict', attemptId, observationId, held: true };
  }
  const [row] = await tx
    .select({ state: usageAttempt.state })
    .from(usageAttempt)
    .where(eq(usageAttempt.id, attemptId));
  if (row === undefined) {
    throw new Rollback({ status: 'conflict' });
  }
  return {
    status: 'applied',
    attemptId,
    observationId,
    state: row.state as AttemptState,
    held: await hasObservation(tx, attemptId, { hold: true }),
    replay,
  };
}

async function appendHold(
  tx: Tx,
  context: AttemptContext,
  reason: HoldReason,
  incoming: Observation,
  now: string,
): Promise<string> {
  const evidence = evidenceSchema.parse({
    version: 1,
    operationId: context.operation.id,
    physicalDispatchKey: context.attempt.physicalDispatchKey,
    logicalAttemptId: context.attempt.logicalAttemptId,
    executionInvocationId: invocationOf(context.operation),
    routeId: context.operation.routeId,
    issuer: context.lane.issuer,
    billingNamespace: context.lane.billingNamespace,
    providerEffectId: null,
    amountLexeme: null,
    final: false,
    measurements: [
      { state: 'known', name: HOLD_REASON_MEASUREMENT, value: reason },
    ],
    evidenceDigest: canonicalDigest({
      reason,
      attemptId: context.attempt.id,
      incomingEvidenceDigest: incoming.evidence.evidenceDigest,
    }),
  });
  const kind = holdKind(reason);
  return appendObservation(tx, {
    id: randomUUID(),
    attemptId: context.attempt.id,
    kind,
    evidence,
    digest: canonicalDigest({
      kind,
      evidence,
      actorId: incoming.actorId,
      source: incoming.source,
    }),
    actorId: incoming.actorId,
    source: incoming.source,
    observedAt: now,
    requiresHold: true,
    // First hold records the current lane revision; a repeat keeps the original.
    holdLaneRevision: context.lane.revision,
  });
}

async function moveToUncertain(tx: Tx, attemptId: string): Promise<void> {
  const moved = await tx
    .update(usageAttempt)
    .set({ state: 'uncertain' })
    .where(
      and(
        eq(usageAttempt.id, attemptId),
        eq(usageAttempt.state, 'dispatch_committed'),
      ),
    )
    .returning({ id: usageAttempt.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }
}

async function assignEffect(
  tx: Tx,
  attemptId: string,
  effect: EffectTriplet,
): Promise<void> {
  const moved = await tx
    .update(usageAttempt)
    .set({
      effectIssuer: effect.issuer,
      billingNamespace: effect.billingNamespace,
      providerEffectId: effect.providerEffectId,
    })
    .where(
      and(
        eq(usageAttempt.id, attemptId),
        inArray(usageAttempt.state, ['dispatch_committed', 'uncertain']),
      ),
    )
    .returning({ id: usageAttempt.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }
}

export async function numericEqual(
  tx: Tx,
  a: string,
  b: string,
): Promise<boolean> {
  const result = await tx.execute<{ eq: boolean }>(
    sql`select ${a}::numeric = ${b}::numeric as eq`,
  );
  return result.rows[0]?.eq === true;
}

/**
 * The single SQL-only transition for one already-authenticated observation. It
 * assumes the finance lock is held, the attempt context was read under it and
 * `now` is the transaction's sampled instant. A refusal is returned only before
 * any write; callers inside a larger transaction must roll back on it.
 */
export async function applyObservation(
  tx: Tx,
  context: AttemptContext,
  observation: Observation,
  now: string,
): Promise<ApplyOutcome> {
  const { attempt, operation } = context;
  const digest = observationDigest(observation);
  const prior = await findObservationId(tx, attempt.id, digest);
  if (prior !== undefined) {
    return finish(tx, attempt.id, prior, true, false);
  }
  const { evidence } = observation;
  const base = {
    attemptId: attempt.id,
    kind: observation.kind,
    evidence,
    digest,
    actorId: observation.actorId,
    source: observation.source,
    observedAt: observation.observedAt,
    requiresHold: false,
    holdLaneRevision: null,
  } as const;
  const plain = (): Promise<string> =>
    appendObservation(tx, { id: randomUUID(), ...base });

  if (observation.kind === 'release_reserved') {
    // Commitment won, or already released by another observation: refuse.
    if (
      attempt.state !== 'reserved' ||
      evidence.providerEffectId !== null ||
      evidence.amountLexeme !== null
    ) {
      return denied('not_reserved');
    }
    const id = await plain();
    const moved = await tx
      .update(usageAttempt)
      .set({ state: 'released', releaseObservationId: id, finalizedAt: now })
      .where(
        and(
          eq(usageAttempt.id, attempt.id),
          eq(usageAttempt.state, 'reserved'),
        ),
      )
      .returning({ id: usageAttempt.id });
    if (moved.length !== 1) {
      throw new Rollback({ status: 'conflict' });
    }
    return finish(tx, attempt.id, id, false, false);
  }

  if (observation.kind === 'verified_pre_send_abort') {
    // Evidence only: never releases a committed attempt.
    return finish(tx, attempt.id, await plain(), false, false);
  }

  const effect = evidenceEffect(evidence);
  const claim = claimOf(
    storedEffect(attempt),
    effect,
    effect === null ? false : await effectHeldByOther(tx, attempt.id, effect),
  );

  if (observation.kind === 'conflict') {
    const id = await plain();
    await appendHold(tx, context, 'reported_conflict', observation, now);
    return finish(tx, attempt.id, id, false, true);
  }

  if (observation.kind !== 'final_charge') {
    // partial, uncertain, known_noncharge: pending exposure stays, state moves
    // to uncertain, and an effect is assigned at most once.
    const plan = planNonFinal({ state: attempt.state, claim });
    const id = await plain();
    if (plan.toUncertain) {
      await moveToUncertain(tx, attempt.id);
    }
    if (plan.assignEffect && effect !== null) {
      await assignEffect(tx, attempt.id, effect);
    }
    for (const reason of plan.reasons) {
      await appendHold(tx, context, reason, observation, now);
    }
    return finish(tx, attempt.id, id, false, plan.reasons.length > 0);
  }

  const amount = amountOf(evidence);

  if (attempt.state === 'settled') {
    const settled = attempt.actualUsd;
    const equal =
      amount === undefined || settled === null
        ? undefined
        : await numericEqual(tx, settled, canonicalDecimal(amount));
    const repeat = planSettledRepeat({ amountEqual: equal, claim });
    const id = await plain();
    if ('same' in repeat) {
      return finish(tx, attempt.id, id, true, false);
    }
    await appendHold(tx, context, repeat.reason, observation, now);
    return finish(
      tx,
      attempt.id,
      id,
      false,
      repeat.reason !== 'malformed_evidence',
    );
  }

  const quote = quoteSchema.safeParse(attempt.quoteEvidence);
  const lacksMetering =
    !quote.success ||
    missingMetering(quote.data.nativeUnitMaxima, evidence.measurements).length >
      0;
  const zeroExceptionReady =
    operation.closedToNewAt !== null &&
    (await hasObservation(tx, attempt.id, { kind: 'verified_pre_send_abort' }));
  const plan = planFinal({
    state: attempt.state,
    final: evidence.final,
    amount,
    source: observation.source,
    evidenceHasEffectId: effect !== null,
    claim,
    zeroExceptionReady,
    routeAnomaly:
      evidence.routeId !== operation.routeId ||
      evidence.issuer !== context.lane.issuer ||
      evidence.billingNamespace !== context.lane.billingNamespace,
    missingMetering: lacksMetering,
  });

  const id = await plain();
  if (plan.action !== 'book' || amount === undefined) {
    // Not bookable: pending exposure stays; an unfinished attempt is uncertain.
    if (attempt.state === 'dispatch_committed' && plan.action === 'retain') {
      await moveToUncertain(tx, attempt.id);
    }
    for (const reason of plan.reasons) {
      await appendHold(tx, context, reason, observation, now);
    }
    return finish(tx, attempt.id, id, false, plan.action === 'conflict');
  }

  const booked = microusdCeil(amount);
  const moved = await tx
    .update(usageAttempt)
    .set({
      state: 'settled',
      actualUsd: canonicalDecimal(amount),
      finalObservationId: id,
      finalizedAt: now,
      ...(plan.assignEffect && effect !== null
        ? {
            effectIssuer: effect.issuer,
            billingNamespace: effect.billingNamespace,
            providerEffectId: effect.providerEffectId,
          }
        : {}),
    })
    .where(
      and(
        eq(usageAttempt.id, attempt.id),
        inArray(usageAttempt.state, ['dispatch_committed', 'uncertain']),
      ),
    )
    .returning({ id: usageAttempt.id });
  if (moved.length !== 1) {
    throw new Rollback({ status: 'conflict' });
  }

  const reasons: HoldReason[] = [...plan.reasons];
  const totals = await readTotals(tx, operation.id);
  if (
    totals === undefined ||
    isOverrun({
      bookedMicrousd: booked,
      reservedMicrousd: attempt.reservedMicrousd,
      settledTotalMicrousd: totals.settled,
      capMicrousd: totals.capMicrousd,
    })
  ) {
    reasons.push('overrun');
  }
  // Each reason is its own sticky observation; the charge stays booked in full.
  for (const reason of reasons) {
    await appendHold(tx, context, reason, observation, now);
  }
  return finish(tx, attempt.id, id, false, false);
}

/* ---------- Runtime and guard entry ---------- */

export type ObserveResult =
  Applied | ConflictRecorded | Refusal | Conflict | CommitUnknown;

/**
 * Record one observation for an attempt. Evidence is normalized and validated
 * before the transaction; authentication and correlation are checked under the
 * finance lock. After `commitUnknown` call again with the same observation: the
 * exact digest makes the retry an idempotent readback and never a send.
 */
export async function observeAttempt(
  db: Db,
  trusted: TrustedEvidenceSource,
  attemptId: string,
  exactCorrelation: Correlation,
  observation: Observation,
): Promise<ObserveResult> {
  const parsed = parseObservation(attemptId, exactCorrelation, observation);
  if ('status' in parsed) {
    return parsed;
  }
  return runTransaction<ApplyOutcome>(db, (tx, fin) =>
    observeIn(tx, fin, trusted, parsed, undefined),
  );
}

export interface ParsedObservation {
  readonly attemptId: string;
  readonly correlation: Correlation;
  readonly observation: Observation;
}

/** Validation before any transaction opens; the same parse serves both entry points. */
export function parseObservation(
  attemptId: string,
  exactCorrelation: Correlation,
  observation: Observation,
): ParsedObservation | Refusal {
  const id = z.uuid().safeParse(attemptId);
  const correlation = correlationSchema.safeParse(exactCorrelation);
  const parsed = observationSchema.safeParse(observation);
  if (!id.success || !correlation.success || !parsed.success) {
    return denied('invalid_input');
  }
  // Only the owner decides holds, and the evidence names the exact binding.
  if (
    parsed.data.requiresHold ||
    !evidenceMatchesIdentity(parsed.data.evidence, correlation.data)
  ) {
    return denied('invalid_input');
  }
  return {
    attemptId: id.data,
    correlation: correlation.data,
    observation: parsed.data,
  };
}

/**
 * Transaction-scoped observation core. Refusals are returned before the first
 * write; a conflict throws `Rollback`. `run` is the caller's Durable Run for the
 * composed form and is absent for the standalone form.
 */
export async function observeIn(
  tx: Tx,
  fin: FinanceLock,
  trusted: TrustedEvidenceSource,
  input: ParsedObservation,
  run: RunRef | undefined,
): Promise<ApplyOutcome> {
  assertActive(fin, tx);
  const now = await sampleNow(tx);
  const context = await loadAttemptContext(tx, input.attemptId);
  if (context === undefined) {
    return denied('attempt_missing');
  }
  if (run !== undefined) {
    const mismatch = requireRun(context.operation, run);
    if (mismatch !== undefined) {
      return denied(mismatch);
    }
  }
  if (
    !sameCorrelation(
      input.correlation,
      storedCorrelation(context.operation, context.lane, context.attempt),
    )
  ) {
    return denied('correlation_mismatch');
  }
  const authenticated = await trusted.authenticate(tx, {
    source: input.observation.source,
    actorId: input.observation.actorId,
    attemptId: input.attemptId,
    correlation: input.correlation,
    evidenceDigest: input.observation.evidence.evidenceDigest,
  });
  if (!authenticated.ok) {
    return denied('evidence_unauthenticated');
  }
  return applyObservation(tx, context, input.observation, now);
}
